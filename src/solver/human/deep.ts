/**
 * Deeper fallback search for small puzzles (cuboids whose faces only half-turn), where a
 * piece sometimes needs a long sequence that keeps every finished piece in place. IDA*
 * over the tracked stickers, guided by an exact distance table per sticker orbit: each
 * table is a full BFS of that orbit's tracked stickers alone, so the max over orbits is
 * a lower bound on the moves needed.
 */
import type { Move } from '../../engine/types';
import type { Analysis } from './pieces';

export interface Item {
  from: number;
  to: number;
  /** Twin class: items with equal class are interchangeable (compared as sets). */
  cls: number;
}

const MAX_TABLE = 400000;

export function deepSearch(
  an: Analysis,
  items: Item[],
  needParity: number,
  nodeBudget: number,
  maxDepth = 24,
): Move[] | null {
  const moves = an.moves;
  const perms = an.movePerm;
  const mpar = an.moveParity;
  const grips = Int32Array.from(moves, (m) => m.grip);

  // Group items by sticker orbit; within each group keep twins adjacent.
  const byOrbit = new Map<number, Item[]>();
  for (const it of items) {
    const o = an.stickerOrbit[it.to];
    let l = byOrbit.get(o);
    if (!l) byOrbit.set(o, (l = []));
    l.push(it);
  }
  const groups = [...byOrbit.values()].map((l) => l.sort((a, b) => a.cls - b.cls));
  const order = groups.flat();
  const K = order.length;
  const cls = Int32Array.from(order, (i) => i.cls);
  const ranges: [number, number][] = [];
  {
    let at = 0;
    for (const g of groups) {
      ranges.push([at, at + g.length]);
      at += g.length;
    }
  }

  const canonRange = (buf: Int32Array, a: number, b: number) => {
    for (let i = a + 1; i < b; i++) {
      const v = buf[i];
      const c = cls[i];
      let j = i - 1;
      // Sort only inside runs of equal class.
      while (j >= a && cls[j] === c && buf[j] > v) {
        buf[j + 1] = buf[j];
        j--;
      }
      buf[j + 1] = v;
    }
  };
  const keyOf = (buf: Int32Array, a: number, b: number) => {
    let k = '';
    for (let i = a; i < b; i++) k += String.fromCharCode(buf[i]);
    return k;
  };

  // Exact distance tables per orbit group (BFS from the goal; the move set is closed
  // under inverses, so distances are symmetric).
  const tables: (Map<string, number> | null)[] = ranges.map(([a, b]) => {
    const len = b - a;
    const start = new Int32Array(len);
    for (let i = 0; i < len; i++) start[i] = order[a + i].to;
    const localCls = cls.slice(a, b);
    const canon = (buf: Int32Array) => {
      for (let i = 1; i < len; i++) {
        const v = buf[i];
        let j = i - 1;
        while (j >= 0 && localCls[j] === localCls[i] && buf[j] > v) {
          buf[j + 1] = buf[j];
          j--;
        }
        buf[j + 1] = v;
      }
    };
    const key = (buf: Int32Array) => {
      let k = '';
      for (let i = 0; i < len; i++) k += String.fromCharCode(buf[i]);
      return k;
    };
    canon(start);
    const dist = new Map<string, number>([[key(start), 0]]);
    let frontier: Int32Array[] = [start];
    for (let d = 1; frontier.length; d++) {
      const next: Int32Array[] = [];
      for (const st of frontier) {
        for (const perm of perms) {
          const nx = new Int32Array(len);
          for (let i = 0; i < len; i++) nx[i] = perm[st[i]];
          canon(nx);
          const k = key(nx);
          if (dist.has(k)) continue;
          dist.set(k, d);
          next.push(nx);
          if (dist.size > MAX_TABLE) return null;
        }
      }
      frontier = next;
    }
    return dist;
  });

  const goal = new Int32Array(K);
  for (let i = 0; i < K; i++) goal[i] = order[i].to;
  for (const [a, b] of ranges) canonRange(goal, a, b);

  const h = (buf: Int32Array) => {
    let best = 0;
    for (let r = 0; r < ranges.length; r++) {
      const t = tables[r];
      if (!t) continue;
      const v = t.get(keyOf(buf, ranges[r][0], ranges[r][1]));
      if (v === undefined) return Infinity;
      if (v > best) best = v;
    }
    return best;
  };

  const root = new Int32Array(K);
  for (let i = 0; i < K; i++) root[i] = order[i].from;
  for (const [a, b] of ranges) canonRange(root, a, b);
  const isGoal = (buf: Int32Array) => {
    for (let i = 0; i < K; i++) if (buf[i] !== goal[i]) return false;
    return true;
  };

  const stack: Int32Array[] = [];
  for (let d = 0; d <= maxDepth + 1; d++) stack.push(new Int32Array(K));
  const path: number[] = [];
  let nodes = 0;

  const dfs = (depth: number, bound: number, last: number, par: number): boolean => {
    const cur = stack[depth];
    const est = h(cur);
    if (depth + est > bound) return false;
    if (est === 0 && isGoal(cur) && (needParity < 0 || par === needParity)) return true;
    if (depth === bound) return false;
    if (++nodes > nodeBudget) throw STOP;
    const nx = stack[depth + 1];
    for (let mi = 0; mi < moves.length; mi++) {
      if (grips[mi] === last) continue;
      const perm = perms[mi];
      for (let i = 0; i < K; i++) nx[i] = perm[cur[i]];
      for (const [a, b] of ranges) canonRange(nx, a, b);
      path.push(mi);
      if (dfs(depth + 1, bound, grips[mi], par ^ mpar[mi])) return true;
      path.pop();
    }
    return false;
  };

  stack[0].set(root);
  const h0 = h(root);
  if (h0 === Infinity) return null;
  try {
    for (let bound = h0; bound <= maxDepth; bound++) {
      path.length = 0;
      if (dfs(0, bound, -1, 0)) return path.map((mi) => moves[mi]);
    }
  } catch (e) {
    if (e !== STOP) throw e;
  }
  return null;
}

const STOP = new Error('budget');
