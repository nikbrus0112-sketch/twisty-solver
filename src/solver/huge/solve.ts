// Big-cube solver (N×N×N, any N ≥ 4; used above 10, where the other solvers don't reach).
//
//   1. Middle centers (odd N): slice turns put the six fixed centers home.
//   2. Edge parity: each wing orbit whose 24 wings form an odd permutation gets one quarter
//      turn of its inner layer, so everything after can be done with 3-cycles.
//   3. Corners (and middle edges on odd N) as a 3×3 with two-phase. Outer turns don't change
//      wing-orbit parity, and the inner pieces are fixed later anyway.
//   4. Centers, orbit by orbit, with pure 3-cycles from the library.
//   5. Edges (wings), orbit by orbit, with pure 3-cycles.
// Steps 4 and 5 never disturb what earlier steps placed.
import { type Move, type Puzzle, type State, makeShape, solvedState } from '../../engine';
import { Aborted } from '../fewest/coord';
import { solveKociemba } from '../fewest/kociemba';
import type { SolveOptions, SolveResult, SolveStage } from '../types';
import { EngineLink, Grid } from './grid';
import { type Entry, type Library, type OrbitKind, REF, labelCoords, library, unpack } from './library';

interface Plan {
  label: string;
  /** Moves as [axis, layer, q] triples, flattened. */
  moves: number[];
}

const links = new WeakMap<Puzzle, EngineLink>();

export function solveHugeCube(puzzle: Puzzle, state: State, opts: SolveOptions = {}): SolveResult {
  const t0 = performance.now();
  const check = () => {
    if (opts.signal?.aborted) throw new Aborted();
  };
  const dims = puzzle.def.dims;
  if (!dims || dims[0] !== dims[1] || dims[1] !== dims[2] || dims[0] < 4) throw new Error('Big-cube solver needs an N×N×N cube, N ≥ 4');
  let link = links.get(puzzle);
  if (!link) links.set(puzzle, (link = new EngineLink(puzzle)));
  const grid = link.grid;
  const n = grid.n;
  const odd = n % 2 === 1;
  const mid = (n - 1) / 2;

  // Current and target color of every grid sticker.
  const col = new Uint8Array(grid.size);
  const tgt = new Uint8Array(grid.size);
  for (let i = 0; i < grid.size; i++) {
    const pos = link.posOf[i];
    col[i] = puzzle.stickers[state[pos]].color;
    tgt[i] = puzzle.stickers[pos].color;
  }

  const plans: Plan[] = [];
  let plan: Plan = { label: '', moves: [] };
  const stage = (label: string) => plans.push((plan = { label, moves: [] }));
  const layerCache = new Map<number, number[]>();
  const tmp = new Uint8Array(grid.size);
  /** Apply a move to `col` (whole layer) and record it. */
  const turn = (axis: number, layer: number, q: number) => {
    q = ((q % 4) + 4) % 4;
    if (!q) return;
    const key = axis * n + layer;
    let ids = layerCache.get(key);
    if (!ids) layerCache.set(key, (ids = grid.layer(axis, layer)));
    for (const i of ids) tmp[i] = col[i];
    for (const i of ids) col[grid.turn(i, axis, layer, q)] = tmp[i];
    plan.moves.push(axis, layer, q);
  };

  // 1. Middle centers.
  if (odd) {
    stage('Middle centers');
    const ids = [0, 1, 2].flatMap((a) => [-1, 1].map((s) => grid.index(a, s, [mid, mid, mid])));
    const home = () => ids.every((i) => col[i] === tgt[i]);
    if (!home()) {
      // Breadth-first over slice turns of the middle layers (at most 24 orientations).
      const start = ids.map((i) => col[i]);
      const key = (c: number[]) => c.join('');
      const prev = new Map<string, { from: string; mv: [number, number] } | null>([[key(start), null]]);
      const states = new Map<string, number[]>([[key(start), start]]);
      const goal = key(ids.map((i) => tgt[i]));
      const queue = [key(start)];
      while (queue.length && !prev.has(goal)) {
        const k = queue.shift()!;
        const c = states.get(k)!;
        for (let a = 0; a < 3; a++)
          for (let q = 1; q < 4; q++) {
            const nc = c.slice();
            ids.forEach((id, j) => {
              const to = ids.indexOf(grid.turn(id, a, mid, q));
              nc[to] = c[j];
            });
            const nk = key(nc);
            if (prev.has(nk)) continue;
            prev.set(nk, { from: k, mv: [a, q] });
            states.set(nk, nc);
            queue.push(nk);
          }
      }
      const path: [number, number][] = [];
      for (let k = goal; prev.get(k); k = prev.get(k)!.from) path.unshift(prev.get(k)!.mv);
      for (const [a, q] of path) turn(a, mid, q);
    }
  }

  // Wing orbits: k = 1 .. (layers before the middle).
  const wingOrbits: number[] = [];
  for (let k = 1; k < n - 1 - k; k++) wingOrbits.push(k);
  const wingLib = library('wing');
  const wingPos = (k: number) => mapOrbit(wingLib, grid, { 0: 0, [REF - 1]: n - 1, 1: k, 7: n - 1 - k });

  // 2. Edge parity.
  stage('Edge parity');
  for (const k of wingOrbits) {
    const pos = wingPos(k);
    if (wingParity(wingLib, pos, col, tgt)) turn(0, k, 1);
  }

  // 3. Corners and middle edges as a 3×3.
  stage(odd ? 'Corners and middle edges' : 'Corners');
  check();
  opts.onProgress?.(0.02, 'Corners');
  solve3x3(grid, col, tgt, odd, turn, check);

  // 4. Centers.
  stage('Centers');
  const orbits: { lib: Library; pos: number[] }[] = [];
  const seen = new Uint8Array(grid.size);
  for (let a = 1; a < n - 1; a++)
    for (let b = 1; b < n - 1; b++) {
      if (odd && a === mid && b === mid) continue;
      const seed = grid.index(0, 1, [n - 1, a, b]);
      if (seen[seed]) continue;
      let kind: OrbitKind;
      let vm: Record<number, number>;
      const A = n - 1 - a;
      const B = n - 1 - b;
      if (a === b || a === B) {
        kind = 'diag';
        vm = { 1: a, 7: A };
      } else if (odd && (a === mid || b === mid)) {
        const v = a === mid ? b : a;
        kind = 'tee';
        vm = { 1: v, 7: n - 1 - v, 4: mid };
      } else {
        kind = 'generic';
        vm = { 1: a, 2: b, 7: A, 6: B };
      }
      vm[0] = 0;
      vm[REF - 1] = n - 1;
      const lib = library(kind);
      const pos = mapOrbit(lib, grid, vm);
      for (const p of pos) seen[p] = 1;
      if (!pos.includes(seed)) throw new Error('internal: orbit mapping');
      orbits.push({ lib, pos: Object.assign(pos, { vm }) });
    }
  const total = orbits.length + wingOrbits.length;
  let doneCount = 0;
  let lastProgress = performance.now();
  const tick = (note: string) => {
    doneCount++;
    if (performance.now() - lastProgress > 100) {
      lastProgress = performance.now();
      check();
      opts.onProgress?.(0.05 + (0.9 * doneCount) / total, note);
    }
  };
  for (const o of orbits) {
    solveCenterOrbit(o.lib, o.pos, (o.pos as unknown as { vm: Record<number, number> }).vm, col, tgt, plan);
    tick('Centers');
  }

  // 5. Edges.
  stage('Edges');
  for (const k of wingOrbits) {
    const vm = { 0: 0, [REF - 1]: n - 1, 1: k, 7: n - 1 - k };
    solveWingOrbit(wingLib, wingPos(k), vm, col, tgt, plan);
    tick('Edges');
  }

  for (let i = 0; i < grid.size; i++) if (col[i] !== tgt[i]) throw new Error('Big-cube solver: internal error, not solved');

  // Simplify each stage and convert to engine moves.
  const moves: Move[] = [];
  const stages: SolveStage[] = [];
  for (const p of plans) {
    const start = moves.length;
    for (const [a, L, q] of simplifyTriples(p.moves, n)) moves.push(link.toMove(a, L, q));
    if (moves.length > start) stages.push({ label: p.label, start, end: moves.length });
  }
  opts.onProgress?.(1, 'Done');
  return { mode: 'fewest', moves, stages, optimal: false, ms: performance.now() - t0 };
}

/** Grid indices of a library orbit on this cube, given the layer renaming (reference → real). */
function mapOrbit(lib: Library, grid: Grid, vm: Record<number, number>): number[] {
  return labelCoords(lib).map(({ axis, sign, c }) => grid.index(axis, sign, c.map((v) => vm[v]) as number[]));
}

/** Append a library entry's moves (renamed onto this cube) to the plan and apply its effect. */
function play(e: { map: [number, number][]; seq: number[] }, pos: number[], vm: Record<number, number>, col: Uint8Array, plan: Plan) {
  for (const code of e.seq) {
    // unpack(code), inlined: this runs for every move of a big solve.
    const q = code & 3;
    const al = code >> 2;
    const layer = al % REF;
    plan.moves.push((al - layer) / REF, vm[layer], q);
  }
  const m = e.map;
  const n = m.length;
  if (n === 3) {
    const v0 = col[pos[m[0][0]]];
    const v1 = col[pos[m[1][0]]];
    const v2 = col[pos[m[2][0]]];
    col[pos[m[0][1]]] = v0;
    col[pos[m[1][1]]] = v1;
    col[pos[m[2][1]]] = v2;
    return;
  }
  const vals = m.map(([a]) => col[pos[a]]);
  m.forEach(([, b], i) => (col[pos[b]] = vals[i]));
}

function solveCenterOrbit(lib: Library, pos: number[], vm: Record<number, number>, col: Uint8Array, tgt: Uint8Array, plan: Plan) {
  const L = pos.length;
  // Colors now and targets, by label.
  const cur = new Uint8Array(L);
  const T = new Uint8Array(L);
  for (let l = 0; l < L; l++) {
    cur[l] = col[pos[l]];
    T[l] = tgt[pos[l]];
  }
  const done = new Uint8Array(L);
  for (let p = 0; p < L; p++) {
    if (cur[p] === T[p]) {
      done[p] = 1;
      continue;
    }
    let best: Entry | null = null;
    let bestGain = -1;
    for (let q = 0; q < L; q++) {
      if (q === p || done[q] || cur[q] !== T[p]) continue;
      const list = lib.pairList[q * L + p];
      const third = lib.pairThird[q * L + p];
      for (let i = 0; i < list.length; i++) {
        const e = list[i];
        const r = third[i];
        // After: p ← q, r ← p, q ← r.
        if (done[r] && cur[p] !== T[r]) continue;
        const before = (cur[q] === T[q] ? 1 : 0) + (cur[r] === T[r] ? 1 : 0);
        const after = 1 + (cur[p] === T[r] ? 1 : 0) + (cur[r] === T[q] ? 1 : 0);
        const gain = after - before;
        if (!best || gain > bestGain || (gain === bestGain && e.seq.length < best.seq.length)) {
          best = e;
          bestGain = gain;
        }
        if (gain === 3 && e.seq.length <= 8) break;
      }
    }
    if (!best) throw new Error('Big-cube solver: no center cycle found');
    play(best, pos, vm, col, plan);
    for (const [a] of best.map) cur[a] = col[pos[a]];
    done[p] = 1;
  }
}

/** Wing content as the home label of the wing now at each primary label. */
function wingHomes(lib: Library, pos: number[], col: Uint8Array, tgt: Uint8Array) {
  const L = pos.length;
  const key = (a: number, b: number) => a * 8 + b;
  const homeOf = new Map<number, number>();
  for (let l = 0; l < L; l++) if (lib.cls[l] === 0) homeOf.set(key(tgt[pos[l]], tgt[pos[lib.partner[l]]]), l);
  return (l: number) => homeOf.get(key(col[pos[l]], col[pos[lib.partner[l]]]))!;
}

function wingParity(lib: Library, pos: number[], col: Uint8Array, tgt: Uint8Array): boolean {
  const home = wingHomes(lib, pos, col, tgt);
  // Pieces = labels with label < partner; follow the permutation of pieces.
  // A wing is named by its class-0 label; home(x) is where the wing now at x belongs.
  const prim = pos.map((_, l) => l).filter((l) => lib.cls[l] === 0);
  const visited = new Set<number>();
  let parity = 0;
  for (const p of prim) {
    if (visited.has(p)) continue;
    let len = 0;
    for (let x = p; !visited.has(x); x = home(x)) {
      visited.add(x);
      len++;
    }
    parity ^= (len - 1) & 1;
  }
  return parity === 1;
}

function solveWingOrbit(lib: Library, pos: number[], vm: Record<number, number>, col: Uint8Array, tgt: Uint8Array, plan: Plan) {
  const L = pos.length;
  const pieceOf = (l: number) => (lib.cls[l] === 0 ? l : lib.partner[l]);
  const ok = (l: number) => col[pos[l]] === tgt[pos[l]] && col[pos[lib.partner[l]]] === tgt[pos[lib.partner[l]]];
  const done = new Uint8Array(L);
  for (let p = 0; p < L; p++) {
    if (lib.cls[p] !== 0) continue;
    if (ok(p)) {
      done[p] = 1;
      continue;
    }
    // Where is the wing that belongs here? Label x showing p's color with its partner showing p's other color.
    const want1 = tgt[pos[p]];
    const want2 = tgt[pos[lib.partner[p]]];
    let x = -1;
    for (let l = 0; l < L; l++) if (lib.cls[l] === 0 && col[pos[l]] === want1 && col[pos[lib.partner[l]]] === want2) x = l;
    let best: { e: { map: [number, number][]; seq: number[] }; gain: number } | null = null;
    for (const e of lib.byPair.get(x * L + p) ?? []) {
      const pieces = new Set(e.map.map(([a]) => pieceOf(a)));
      let bad = false;
      for (const pc of pieces) if (pc !== p && done[pc]) bad = true;
      if (bad) continue;
      // Gain: does the third wing land home too?
      let gain = 0;
      for (const [a, b] of e.map) if (pieceOf(b) !== p && col[pos[a]] === tgt[pos[b]]) gain++;
      if (!best || gain > best.gain || (gain === best.gain && e.seq.length < best.e.seq.length)) best = { e, gain };
    }
    if (!best) throw new Error(`Big-cube solver: no edge cycle found (x=${x}, p=${p}, unsolved=${[...Array(L).keys()].filter((l) => l === pieceOf(l) && !ok(l)).length})`);
    play(best.e, pos, vm, col, plan);
    done[p] = 1;
  }
}

/** Solve corners (and middle edges, odd N) through the 3×3 two-phase solver. */
function solve3x3(
  grid: Grid,
  col: Uint8Array,
  tgt: Uint8Array,
  odd: boolean,
  turn: (a: number, L: number, q: number) => void,
  check: () => void,
) {
  const n = grid.n;
  const p3 = makeShape('cube-3');
  const link3 = new EngineLink(p3);
  const g3 = link3.grid;
  const big = (v: number) => (v === 0 ? 0 : v === 2 ? n - 1 : (n - 1) / 2);
  const read = () => {
    // Colors of the 54 3×3 positions: corners from the big cube, middle edges too on odd N;
    // everything else reads as solved (centers are home after step 1, even-N edges are virtual).
    const c3 = new Uint8Array(54);
    for (let i = 0; i < 54; i++) {
      const d = g3.decode(i);
      const ones = d.c.filter((v) => v === 1).length;
      const pos3 = link3.posOf[i];
      c3[pos3] =
        ones === 0 || (ones === 1 && odd) ? col[grid.index(d.axis, d.sign, d.c.map(big))] : p3.stickers[pos3].color;
    }
    return c3;
  };
  const toState = (c3: Uint8Array) => {
    const s = solvedState(p3);
    const solvedColors = (pid: number) => p3.pieces[pid].stickers.map((sid) => p3.stickers[sid].color);
    for (const piece of p3.pieces) {
      const have = piece.stickers.map((pos) => c3[pos]);
      const key = [...have].sort().join();
      const src = p3.pieces.find((q) => solvedColors(q.id).sort().join() === key);
      if (!src) throw new Error('Big-cube solver: corner colors not found');
      piece.stickers.forEach((pos, i) => {
        s[pos] = src.stickers.find((sid) => p3.stickers[sid].color === have[i])!;
      });
    }
    return s;
  };
  let s3 = toState(read());
  if (!odd && cornerParity(p3, s3)) {
    turn(1, n - 1, 1);
    s3 = toState(read());
  }
  check();
  const moves = solveKociemba(p3, s3, { check });
  for (const m of moves) {
    const { axis, layer, q } = link3.fromMove(m);
    if (layer === 1 && !odd) throw new Error('Big-cube solver: middle slice on an even cube');
    turn(axis, big(layer), q);
  }
}

function cornerParity(p3: Puzzle, s: State): boolean {
  const corners = p3.pieces.filter((pc) => pc.stickers.length === 3).map((pc) => pc.id);
  const where = new Map<number, number>();
  for (const c of corners) where.set(c, p3.stickers[s[p3.pieces[c].stickers[0]]].piece);
  const seen = new Set<number>();
  let parity = 0;
  for (const c of corners) {
    if (seen.has(c)) continue;
    let len = 0;
    for (let x = c; !seen.has(x); x = where.get(x)!) {
      seen.add(x);
      len++;
    }
    parity ^= (len - 1) & 1;
  }
  return parity === 1;
}

/** Cancel and merge moves on the same axis and layer (moves on one axis commute). */
function simplifyTriples(flat: number[], n: number): [number, number, number][] {
  const out: [number, number, number][] = [];
  for (let i = 0; i < flat.length; i += 3) {
    const a = flat[i];
    const L = flat[i + 1];
    const q = flat[i + 2] % 4;
    if (!q) continue;
    let merged = false;
    for (let k = out.length - 1; k >= 0 && out[k][0] === a; k--) {
      if (out[k][1] === L) {
        const nq = (out[k][2] + q) % 4;
        if (nq === 0) out.splice(k, 1);
        else out[k] = [a, L, nq];
        merged = true;
        break;
      }
    }
    if (!merged) out.push([a, L, q]);
  }
  void n;
  return out;
}
