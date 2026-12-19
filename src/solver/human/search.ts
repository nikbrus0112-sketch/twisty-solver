/**
 * Meet-in-the-middle search on a small set of tracked stickers: find the shortest move
 * sequence that carries each tracked sticker from its current position to its goal,
 * with a required parity on the locked orbits. Only the tracked positions are simulated,
 * and states are deduplicated, so early steps (few tracked stickers) search deep while
 * later steps hit the node budget quickly and leave the work to macros.
 */
import type { Move } from '../../engine/types';
import type { Analysis } from './pieces';

interface Side {
  tuples: Uint16Array;
  parent: Int32Array;
  move: Int16Array;
  par: Int32Array;
  size: number;
  map: Map<number, number>;
  frontier: [number, number];
  depth: number;
}

/** True when the last meetInMiddle call explored everything reachable (so: impossible). */
export let lastExhausted = false;

export function meetInMiddle(
  an: Analysis,
  start: ArrayLike<number>,
  goal: ArrayLike<number>,
  needParity: number,
  budget: number,
  maxDepth = 14,
  /** [start, end) ranges of tracked entries that are interchangeable (twins): compared as sets. */
  groups: [number, number][] = [],
): Move[] | null {
  lastExhausted = false;
  const K = start.length;
  const canon = (buf: Uint16Array, off: number) => {
    for (const [a, b] of groups) {
      for (let i = off + a + 1; i < off + b; i++) {
        const v = buf[i];
        let j = i - 1;
        while (j >= off + a && buf[j] > v) {
          buf[j + 1] = buf[j];
          j--;
        }
        buf[j + 1] = v;
      }
    }
  };
  const moves = an.moves;
  const perms = an.movePerm;
  const mpar = an.moveParity;
  const grips = Int32Array.from(moves, (m) => m.grip);
  const inv = moves.map((m) => {
    const o = an.p.grips[m.grip].order;
    return moves.findIndex((x) => x.grip === m.grip && x.amount === (o - m.amount) % o);
  });
  const cap = budget + moves.length + 2;

  const mk = (): Side => ({
    tuples: new Uint16Array(cap * K),
    parent: new Int32Array(cap),
    move: new Int16Array(cap),
    par: new Int32Array(cap),
    size: 0,
    map: new Map(),
    frontier: [0, 0],
    depth: 0,
  });
  const fwd = mk();
  const bwd = mk();

  const hash = (buf: Uint16Array, off: number, par: number) => {
    let h1 = 0x811c9dc5 ^ par;
    let h2 = 0x9747b28c + par * 31;
    for (let i = 0; i < K; i++) {
      const v = buf[off + i];
      h1 = Math.imul(h1 ^ v, 16777619);
      h2 = Math.imul(h2 ^ (v + i * 0x3c6e), 0x5bd1e995);
      h2 ^= h2 >>> 15;
    }
    return (h1 >>> 0) * 2097152 + ((h2 >>> 0) & 0x1fffff);
  };
  const push = (side: Side, src: ArrayLike<number> | null, srcOff: number, perm: Int32Array | null, parent: number, mv: number, par: number) => {
    const off = side.size * K;
    if (src) {
      for (let i = 0; i < K; i++) side.tuples[off + i] = perm ? perm[src[srcOff + i]] : src[srcOff + i];
    }
    if (groups.length) canon(side.tuples, off);
    side.parent[side.size] = parent;
    side.move[side.size] = mv;
    side.par[side.size] = par;
    return side.size++;
  };

  push(fwd, start, 0, null, -1, -1, 0);
  push(bwd, goal, 0, null, -1, -1, 0);
  const kf = hash(fwd.tuples, 0, 0);
  const kb = hash(bwd.tuples, 0, needParity);
  fwd.map.set(kf, 0);
  bwd.map.set(kb, 0);
  fwd.frontier = [0, 1];
  bwd.frontier = [0, 1];
  if (kf === kb) return [];

  const pathFwd = (i: number) => {
    const out: Move[] = [];
    for (; fwd.parent[i] >= 0; i = fwd.parent[i]) out.push(moves[fwd.move[i]]);
    return out.reverse();
  };
  const pathBwd = (i: number) => {
    const out: Move[] = [];
    for (; bwd.parent[i] >= 0; i = bwd.parent[i]) out.push(moves[bwd.move[i]]);
    return out;
  };

  while (fwd.depth + bwd.depth < maxDepth) {
    const fs = fwd.frontier[1] - fwd.frontier[0];
    const bs = bwd.frontier[1] - bwd.frontier[0];
    if (fs === 0 || bs === 0) {
      lastExhausted = true;
      return null;
    }
    const side = fs <= bs ? fwd : bwd;
    const other = side === fwd ? bwd : fwd;
    const isF = side === fwd;
    const [a, b] = side.frontier;
    for (let node = a; node < b; node++) {
      const lastGrip = side.move[node] >= 0 ? grips[side.move[node]] : -1;
      const off = node * K;
      for (let mi = 0; mi < moves.length; mi++) {
        if (grips[mi] === lastGrip) continue;
        if (side.size >= cap) return null;
        // Forward applies the move; backward applies its inverse (predecessor states).
        const perm = perms[isF ? mi : inv[mi]];
        const par = side.par[node] ^ mpar[mi];
        const id = push(side, side.tuples, off, perm, node, mi, par);
        const key = hash(side.tuples, id * K, isF ? par : par ^ needParity);
        if (side.map.has(key)) {
          side.size--;
          continue;
        }
        side.map.set(key, id);
        const hit = other.map.get(key);
        if (hit !== undefined) {
          const f = isF ? id : hit;
          const bb = isF ? hit : id;
          return [...pathFwd(f), ...pathBwd(bb)];
        }
        if (side.size > budget) return null;
      }
    }
    side.frontier = [b, side.size];
    side.depth++;
  }
  return null;
}
