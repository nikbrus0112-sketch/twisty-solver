/**
 * Big cubes (N ≥ 4): once a solve has reduced the cube (centers solved, edges paired, no
 * parity left), it behaves like a 3×3×3 turned by its outer faces, so the rest can be
 * replaced by a two-phase solve.
 */
import {
  type Move,
  type Puzzle,
  type State,
  applyMoveInPlace,
  dist,
  makeShape,
} from '../../engine';
import { solvable3, solveKociemba } from './kociemba';
import { pieceModel } from './model';

interface Mapping {
  p3: Puzzle;
  /** Big sticker position -> 3×3 position it belongs to. */
  to3: Int32Array;
  /** 3×3 position -> a representative big sticker position. */
  rep: Int32Array;
  /** 3×3 face move grips -> big cube grip with the same name. */
  grip3to: Map<number, number>;
}

const mapCache = new WeakMap<Puzzle, Mapping>();

function mapping(p: Puzzle): Mapping {
  const hit = mapCache.get(p);
  if (hit) return hit;
  const p3 = makeShape('cube-3');
  const n = p.def.dims![0];
  // Outer layer -> ±1, surface -> ±1.5, everything inside -> 0.
  const region = (v: number) =>
    Math.abs(Math.abs(v) - n / 2) < 1e-6 ? Math.sign(v) * 1.5 : Math.abs(v) > n / 2 - 1 ? Math.sign(v) : 0;
  const to3 = Int32Array.from(p.stickers, (s) => {
    const c = s.center.map(region);
    const t = p3.stickers.find((x) => x.face === s.face && dist(x.center, c as never) < 1e-6);
    if (!t) throw new Error('big cube mapping failed');
    return t.id;
  });
  const rep = new Int32Array(p3.stickers.length).fill(-1);
  to3.forEach((j, q) => {
    if (rep[j] < 0) rep[j] = q;
  });
  const grip3to = new Map<number, number>();
  for (const name of ['R', 'L', 'U', 'D', 'F', 'B']) grip3to.set(p3.gripByName.get(name)!, p.gripByName.get(name)!);
  const m = { p3, to3, rep, grip3to };
  mapCache.set(p, m);
  return m;
}

/** The equivalent 3×3×3 state if `s` is reduced, else null. */
export function reducedTo3(p: Puzzle, s: State): State | null {
  const m = mapping(p);
  const col = (q: number) => p.stickers[s[q]].color;
  for (let q = 0; q < s.length; q++) if (col(q) !== col(m.rep[m.to3[q]])) return null;
  const p3 = m.p3;
  const model = pieceModel(p3);
  const col3 = Int32Array.from(p3.stickers, (_, j) => col(m.rep[j]));
  const homeCol = model.slots.map((sl) => sl.map((j) => p3.stickers[j].color));
  const used = new Uint8Array(model.slots.length);
  const s3 = new Uint16Array(p3.stickers.length);
  for (let P = 0; P < model.slots.length; P++) {
    const sl = model.slots[P];
    const k = sl.length;
    let found = false;
    for (let X = 0; X < model.slots.length && !found; X++) {
      if (used[X] || model.slots[X].length !== k) continue;
      for (let o = 0; o < k && !found; o++) {
        let ok = true;
        for (let i = 0; i < k && ok; i++) ok = col3[sl[(i + o) % k]] === homeCol[X][i];
        if (!ok) continue;
        for (let i = 0; i < k; i++) s3[sl[(i + o) % k]] = model.slots[X][i];
        used[X] = 1;
        found = true;
      }
    }
    if (!found) return null;
  }
  return s3;
}

/**
 * Replace everything after the first reduced, parity-free point of `moves` (a solution of
 * `s`) with a two-phase solve. Returns null if that does not make it shorter.
 */
export function finishWithTwoPhase(
  p: Puzzle,
  s: State,
  moves: Move[],
  check?: () => void,
): { cut: number; tail: Move[] } | null {
  const m = mapping(p);
  const cur = s.slice() as State;
  const tmp = new Uint16Array(s.length);
  for (let i = 0; i <= moves.length; i++) {
    if (i > 0) applyMoveInPlace(p, cur, moves[i - 1], tmp);
    if ((i & 15) === 0) check?.();
    const s3 = reducedTo3(p, cur);
    if (!s3 || !solvable3(m.p3, s3)) continue;
    const sol = solveKociemba(m.p3, s3, { target: 20, budgetMs: 250, check });
    const tail = sol.map((mv) => ({ grip: m.grip3to.get(mv.grip)!, amount: mv.amount }));
    return i + tail.length < moves.length ? { cut: i, tail } : null;
  }
  return null;
}
