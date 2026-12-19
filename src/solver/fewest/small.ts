/**
 * Provably optimal solvers (face-turn metric of the engine's grips) for the small puzzles:
 * 2×2×2 (full distance table), Pyraminx (full core table + tips) and Skewb (IDA*).
 */
import { type Move, type Puzzle, type State, applyMoves, gripPerm } from '../../engine';
import {
  type Coord,
  type SearchSpace,
  buildCoord,
  buildPdb,
  followTable,
  idaStar,
  oriCoord,
  permCoord,
} from './coord';
import { type Orbit, makeOrbit, pieceModel, puzzleRotations, readOrbit, rotateState } from './model';


function allAmounts(p: Puzzle, names: string[]): Move[] {
  const out: Move[] = [];
  for (const name of names) {
    const g = p.gripByName.get(name);
    if (g === undefined) throw new Error(`${p.def.id}: no grip ${name}`);
    for (let a = 1; a < p.grips[g].order; a++) out.push({ grip: g, amount: a });
  }
  return out;
}

/** Walk down a full distance table: always take a move that lowers the distance by one. */
function descend(coords: Coord[], dist: Uint8Array, start: number[]): number[] {
  const nMoves = coords[0].nMoves;
  const idx = (v: number[]) => v.reduce((acc, x, i) => acc * coords[i].size + x, 0);
  let cur = start.slice();
  let d = dist[idx(cur)];
  if (d === 255) throw new Error('This position cannot be solved (is the puzzle assembled correctly?)');
  const path: number[] = [];
  while (d > 0) {
    let moved = false;
    for (let m = 0; m < nMoves; m++) {
      const nxt = cur.map((x, i) => coords[i].table[x * nMoves + m]);
      if (dist[idx(nxt)] === d - 1) {
        path.push(m);
        cur = nxt;
        d--;
        moved = true;
        break;
      }
    }
    if (!moved) throw new Error('distance table inconsistent');
  }
  return path;
}

// ---- 2×2×2 --------------------------------------------------------------------------

interface Cube2 {
  moves: Move[];
  orbit: Orbit;
  coords: Coord[];
  dist: Uint8Array;
  dbl: number;
}
const cube2Cache = new WeakMap<Puzzle, Cube2>();

function cube2(p: Puzzle): Cube2 {
  let t = cube2Cache.get(p);
  if (t) return t;
  const model = pieceModel(p);
  const dbl = p.pieces.findIndex((pc) => pc.center.every((c) => c < 0));
  const slots = p.pieces.map((pc) => pc.id).filter((i) => i !== dbl);
  const moves = allAmounts(p, ['R', 'U', 'F']);
  const orbit = makeOrbit(model, slots, moves);
  const all = slots.map((_, i) => i);
  const coords = [buildCoord(permCoord(7, all, all), orbit), buildCoord(oriCoord(7, 3, true), orbit)];
  const dist = buildPdb(coords, [0, 0]);
  t = { moves, orbit, coords, dist, dbl };
  cube2Cache.set(p, t);
  return t;
}

function solveCube2(p: Puzzle, s: State): { moves: Move[]; stages: { label: string; start: number; end: number }[] } {
  const t = cube2(p);
  const model = pieceModel(p);
  for (const rot of puzzleRotations(p)) {
    const r = rotateState(s, rot);
    if (model.stickerSlot[r[model.slots[t.dbl][0]]] !== t.dbl * 8) continue;
    const a = readOrbit(model, t.orbit, r);
    const path = descend(t.coords, t.dist, t.coords.map((c) => c.encode(a)));
    const moves = path.map((m) => rot.moveBack(t.moves[m]));
    return { moves, stages: [{ label: 'Optimal solve', start: 0, end: moves.length }] };
  }
  throw new Error('2×2×2: could not orient the puzzle');
}

// ---- Pyraminx -----------------------------------------------------------------------

interface Pyra {
  moves: Move[];
  orbits: Orbit[];
  coords: Coord[];
  coordOrbit: number[];
  dist: Uint8Array;
  tipGrips: number[];
}
const pyraCache = new WeakMap<Puzzle, Pyra>();

function pyra(p: Puzzle): Pyra {
  let t = pyraCache.get(p);
  if (t) return t;
  const model = pieceModel(p);
  const tipGrips = ['u', 'l', 'r', 'b'].map((n) => p.gripByName.get(n)!);
  const tips = new Set(tipGrips.flatMap((g) => p.grips[g].pieces));
  const axial = p.pieces.filter((pc) => pc.stickers.length === 3 && !tips.has(pc.id)).map((pc) => pc.id);
  const edges = p.pieces.filter((pc) => pc.stickers.length === 2).map((pc) => pc.id);
  const moves = allAmounts(p, ['U', 'L', 'R', 'B']);
  const ax = makeOrbit(model, axial, moves);
  const ed = makeOrbit(model, edges, moves);
  const all6 = edges.map((_, i) => i);
  const coords = [
    buildCoord(oriCoord(4, 3, false), ax),
    buildCoord(permCoord(6, all6, all6), ed),
    buildCoord(oriCoord(6, 2, true), ed),
  ];
  const dist = buildPdb(coords, [0, 0, 0]);
  t = { moves, orbits: [ax, ed], coords, coordOrbit: [0, 1, 1], dist, tipGrips };
  pyraCache.set(p, t);
  return t;
}

function solvePyraminx(p: Puzzle, s: State) {
  const t = pyra(p);
  const model = pieceModel(p);
  const arr = t.orbits.map((o) => readOrbit(model, o, s));
  const start = t.coords.map((c, i) => c.encode(arr[t.coordOrbit[i]]));
  const core = descend(t.coords, t.dist, start).map((m) => t.moves[m]);
  const after = applyMoves(p, s, core);
  const tipMoves: Move[] = [];
  for (const g of t.tipGrips) {
    const st = p.grips[g].stickers;
    for (let a = 0; a < 3; a++) {
      // Tip turned a steps from home: the sticker at perm[x] is x.
      const perm = gripPerm(p, g, a);
      if (st.every((x) => after[perm[x]] === x)) {
        if (a !== 0) tipMoves.push({ grip: g, amount: 3 - a });
        break;
      }
    }
  }
  const moves = [...core, ...tipMoves];
  return {
    moves,
    stages: [
      { label: 'Optimal core', start: 0, end: core.length },
      { label: 'Tips', start: core.length, end: moves.length },
    ].filter((x) => x.end > x.start),
  };
}

// ---- Skewb --------------------------------------------------------------------------

interface Skewb {
  sp: SearchSpace;
  orbits: Orbit[];
  coordOrbit: number[];
  goal: number[];
}
const skewbCache = new WeakMap<Puzzle, Skewb>();

function skewb(p: Puzzle): Skewb {
  let t = skewbCache.get(p);
  if (t) return t;
  const model = pieceModel(p);
  const names = ['R', 'U', 'L', 'B'];
  const moves = allAmounts(p, names);
  // The corner opposite the B grip never moves. The other corners form two orbits: the
  // three grip corners of R, U, L (permuted by B) and the four of the other tetrahedron.
  const orb = (k: number, n: number) => {
    const o = model.orbits.find((x) => x.length === n && model.slots[x[0]].length === k);
    if (!o) throw new Error('skewb: unexpected piece layout');
    return o;
  };
  const ao = makeOrbit(model, orb(3, 3), moves);
  const bo = makeOrbit(model, orb(3, 4), moves);
  const co = makeOrbit(model, orb(1, 6), moves);
  const three = [0, 1, 2];
  const four = [0, 1, 2, 3];
  const six = [0, 1, 2, 3, 4, 5];
  const coords = [
    buildCoord(permCoord(3, three, three), ao),
    buildCoord(oriCoord(3, 3, false), ao),
    buildCoord(permCoord(4, four, four), bo),
    buildCoord(oriCoord(4, 3, false), bo),
    buildCoord(permCoord(6, six, six), co),
  ];
  const goal = [0, 0, 0, 0, 0];
  const pdbs = [
    { coords: [4, 0, 1], dist: buildPdb([coords[4], coords[0], coords[1]], [0, 0, 0]) },
    { coords: [2, 3, 1], dist: buildPdb([coords[2], coords[3], coords[1]], [0, 0, 0]) },
  ];
  t = {
    sp: { coords, pdbs, moves, follow: followTable(p, moves) },
    orbits: [ao, bo, co],
    coordOrbit: [0, 0, 1, 1, 2],
    goal,
  };
  skewbCache.set(p, t);
  return t;
}

function solveSkewb(p: Puzzle, s: State, check?: () => void) {
  const t = skewb(p);
  const model = pieceModel(p);
  const arr = t.orbits.map((o) => readOrbit(model, o, s));
  const start = t.sp.coords.map((c, i) => c.encode(arr[t.coordOrbit[i]]));
  const path = idaStar(t.sp, start, t.goal, 14, check);
  if (!path) throw new Error('This position cannot be solved (is the puzzle assembled correctly?)');
  const moves = path.map((m) => t.sp.moves[m]);
  return { moves, stages: [{ label: 'Optimal solve', start: 0, end: moves.length }] };
}

/** Optimal solve for a puzzle this module handles, or null if it does not handle it. */
export function solveOptimal(
  p: Puzzle,
  s: State,
  check?: () => void,
): { moves: Move[]; stages: { label: string; start: number; end: number }[] } | null {
  if (p.def.id === 'cube-2') return solveCube2(p, s);
  if (p.def.family === 'pyraminx') return solvePyraminx(p, s);
  if (p.def.family === 'skewb') return solveSkewb(p, s, check);
  return null;
}
