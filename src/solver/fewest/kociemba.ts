/**
 * Kociemba two-phase solver for the 3×3×3, built on the engine's own grips.
 *
 * Phase 1 brings the cube into G1 = <U, D, R2, L2, F2, B2> (corners and edges oriented,
 * E-slice edges in the slice); phase 2 solves it with G1 moves. Phase-1 solutions of growing
 * length are each finished by an optimal phase 2, keeping the shortest total until it is
 * short enough or the time budget runs out.
 */
import { type Move, type Puzzle, type State, simplify } from '../../engine';
import {
  type Coord,
  type SearchSpace,
  buildCoord,
  buildPdb,
  comboCoord,
  followTable,
  idaStar,
  oriCoord,
  permCoord,
} from './coord';
import {
  type Arrangement,
  type Orbit,
  type PieceModel,
  applyOrbitMove,
  makeOrbit,
  pieceModel,
  puzzleRotations,
  readOrbit,
  rotateState,
} from './model';

interface Tables {
  model: PieceModel;
  moves: Move[]; // 18 face moves
  cornerO: Orbit;
  edgeO: Orbit;
  centers: number[];
  twist: Coord;
  flip: Coord;
  slice: Coord;
  sliceGoal: number;
  pdbTwist: Uint8Array; // twist * 495 + slice
  pdbFlip: Uint8Array; // flip * 495 + slice
  follow1: Uint8Array;
  /** Is move i a G1 move (U, D or a half turn)? */
  inG1: Uint8Array;
  p2: SearchSpace;
  p2Orbits: { corner: Orbit; edge: Orbit };
  p2MoveIndex: number[]; // phase-2 move -> index into `moves`
}

const cache = new WeakMap<Puzzle, Tables>();

function tables(p: Puzzle): Tables {
  const hit = cache.get(p);
  if (hit) return hit;
  const model = pieceModel(p);
  const faceNames = ['U', 'D', 'R', 'L', 'F', 'B'];
  const moves: Move[] = [];
  for (const n of faceNames) for (let a = 1; a <= 3; a++) moves.push({ grip: p.gripByName.get(n)!, amount: a });
  const inG1 = new Uint8Array(moves.length);
  moves.forEach((m, i) => (inG1[i] = i < 6 || m.amount === 2 ? 1 : 0));
  const p2MoveIndex = moves.map((_, i) => i).filter((i) => inG1[i]);
  const p2Moves = p2MoveIndex.map((i) => moves[i]);

  const corners = model.orbits.find((o) => model.slots[o[0]].length === 3)!;
  const edges = model.orbits.find((o) => model.slots[o[0]].length === 2)!;
  const centers = p.pieces.filter((pc) => pc.stickers.length === 1).map((pc) => pc.id);
  const cornerO = makeOrbit(model, corners, moves);
  const edgeO = makeOrbit(model, edges, moves);
  // E-slice edges: no U or D sticker (y = 0).
  const sliceLocal = edges.map((e, i) => (Math.abs(p.pieces[e].center[1]) < 1e-6 ? i : -1)).filter((i) => i >= 0);
  const udLocal = edges.map((_, i) => i).filter((i) => !sliceLocal.includes(i));

  const twist = buildCoord(oriCoord(8, 3, true), cornerO);
  const flip = buildCoord(oriCoord(12, 2, true), edgeO);
  const sliceDef = comboCoord(12, sliceLocal);
  const slice = buildCoord(sliceDef, edgeO);
  const id12: Arrangement = { perm: new Int32Array(12).map((_, i) => i), ori: new Int32Array(12) };
  const sliceGoal = sliceDef.encode(id12);
  const pdbTwist = buildPdb([twist, slice], [0, sliceGoal]);
  const pdbFlip = buildPdb([flip, slice], [0, sliceGoal]);

  const c2 = makeOrbit(model, corners, p2Moves);
  const e2 = makeOrbit(model, edges, p2Moves);
  const all8 = [0, 1, 2, 3, 4, 5, 6, 7];
  const cperm = buildCoord(permCoord(8, all8, all8), c2);
  const eperm = buildCoord(permCoord(12, udLocal, udLocal), e2);
  const sperm = buildCoord(permCoord(12, sliceLocal, sliceLocal), e2);
  const p2: SearchSpace = {
    coords: [cperm, eperm, sperm],
    pdbs: [
      { coords: [0, 2], dist: buildPdb([cperm, sperm], [0, 0]) },
      { coords: [1, 2], dist: buildPdb([eperm, sperm], [0, 0]) },
    ],
    moves: p2Moves,
    follow: followTable(p, p2Moves),
  };
  const t: Tables = {
    model,
    moves,
    cornerO,
    edgeO,
    centers,
    twist,
    flip,
    slice,
    sliceGoal,
    pdbTwist,
    pdbFlip,
    follow1: followTable(p, moves),
    inG1,
    p2,
    p2Orbits: { corner: c2, edge: e2 },
    p2MoveIndex,
  };
  cache.set(p, t);
  return t;
}

/** Build tables ahead of time (e.g. while the user is still scrambling). */
export function warmKociemba(p: Puzzle): void {
  tables(p);
}

export interface TwoPhaseOptions {
  /** Stop as soon as a solution of at most this many moves is found. */
  target?: number;
  /** Stop improving after this many ms (once some solution exists). */
  budgetMs?: number;
  check?: () => void;
}

/** Solve a 3×3×3 state. Returns engine moves (may include a whole-cube reorientation via grip relabeling). */
export function solveKociemba(p: Puzzle, s: State, opts: TwoPhaseOptions = {}): Move[] {
  const t = tables(p);
  const target = opts.target ?? 20;
  const budget = opts.budgetMs ?? 400;
  const t0 = performance.now();
  // Reorient so the centers are home; moves found are mapped back through the rotation.
  const rot = puzzleRotations(p).find((r) => {
    const rs = rotateState(s, r);
    return t.centers.every((c) => rs[p.pieces[c].stickers[0]] === p.pieces[c].stickers[0]);
  });
  if (!rot) throw new Error('3×3×3: could not orient the centers');
  const rs = rotateState(s, rot);
  const corners = readOrbit(t.model, t.cornerO, rs);
  const edges = readOrbit(t.model, t.edgeO, rs);

  const N = t.moves.length;
  const tw0 = t.twist.encode(corners);
  const fl0 = t.flip.encode(edges);
  const sl0 = t.slice.encode(edges);
  const h1 = (tw: number, fl: number, sl: number) =>
    Math.max(t.pdbTwist[tw * 495 + sl], t.pdbFlip[fl * 495 + sl]);
  if (t.pdbTwist[tw0 * 495 + sl0] === 255 || t.pdbFlip[fl0 * 495 + sl0] === 255) {
    throw new Error('This position cannot be solved (is the puzzle assembled correctly?)');
  }

  let best: number[] | null = null;
  let bestLen = 99;
  const path: number[] = [];
  let nodes = 0;
  let stop = false;
  const cTmp: Arrangement[] = [];
  const eTmp: Arrangement[] = [];
  for (let i = 0; i < 2; i++) {
    cTmp.push({ perm: new Int32Array(8), ori: new Int32Array(8) });
    eTmp.push({ perm: new Int32Array(12), ori: new Int32Array(12) });
  }

  const phase2 = () => {
    // Arrangement after phase 1.
    let c = corners;
    let e = edges;
    let k = 0;
    for (const m of path) {
      c = applyOrbitMove(t.cornerO, c, m, cTmp[k & 1]);
      e = applyOrbitMove(t.edgeO, e, m, eTmp[k & 1]);
      k++;
    }
    const start = t.p2.coords.map((co, i) => co.encode(i === 0 ? c : e));
    const limit = Math.min(bestLen - 1 - path.length, 18);
    if (limit < 0) return;
    const sol = idaStar(t.p2, start, [0, 0, 0], limit, opts.check);
    if (sol) {
      const full = [...path, ...sol.map((m) => t.p2MoveIndex[m])];
      const len = simplify(p, full.map((m) => t.moves[m])).length;
      if (len < bestLen) {
        bestLen = len;
        best = full;
      }
    }
  };

  const dfs = (tw: number, fl: number, sl: number, togo: number, prev: number) => {
    if (stop) return;
    if (togo === 0) {
      if (tw === 0 && fl === 0 && sl === t.sliceGoal && (prev === N || !t.inG1[prev])) {
        phase2();
        if (bestLen <= target) stop = true;
        else if (best && performance.now() - t0 > budget) stop = true;
      }
      return;
    }
    if (h1(tw, fl, sl) > togo) return;
    if ((++nodes & 0x3fff) === 0) {
      opts.check?.();
      if (best && performance.now() - t0 > budget) stop = true;
    }
    for (let m = 0; m < N; m++) {
      if (!t.follow1[prev * N + m]) continue;
      const ntw = t.twist.table[tw * N + m];
      const nfl = t.flip.table[fl * N + m];
      const nsl = t.slice.table[sl * N + m];
      // Arriving in G1 early with moves still to go wastes them unless the next stays out.
      path.push(m);
      dfs(ntw, nfl, nsl, togo - 1, m);
      path.pop();
      if (stop) return;
    }
  };

  for (let d1 = h1(tw0, fl0, sl0); d1 <= 20 && !stop; d1++) {
    if (best && d1 >= bestLen) break;
    dfs(tw0, fl0, sl0, d1, N);
  }
  if (!best) throw new Error('3×3×3: no solution found');
  const moves = simplify(
    p,
    (best as number[]).map((m) => t.moves[m]),
  );
  return moves.map((m) => rot.moveBack(m));
}

/** Is this 3×3×3 state solvable (right parities)? A wrongly reassembled or parity-broken state is not. */
export function solvable3(p: Puzzle, s: State): boolean {
  const t = tables(p);
  const rot = puzzleRotations(p).find((r) => {
    const rs = rotateState(s, r);
    return t.centers.every((c) => rs[p.pieces[c].stickers[0]] === p.pieces[c].stickers[0]);
  });
  if (!rot) return false;
  const rs = rotateState(s, rot);
  const c = readOrbit(t.model, t.cornerO, rs);
  const e = readOrbit(t.model, t.edgeO, rs);
  const parity = (perm: Int32Array) => {
    let x = 0;
    for (let i = 0; i < perm.length; i++) for (let j = i + 1; j < perm.length; j++) if (perm[j] < perm[i]) x ^= 1;
    return x;
  };
  const sum = (a: Int32Array) => a.reduce((x, y) => x + y, 0);
  return parity(c.perm) === parity(e.perm) && sum(c.ori) % 3 === 0 && sum(e.ori) % 2 === 0;
}
