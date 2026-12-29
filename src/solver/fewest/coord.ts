/**
 * Coordinates (small integers that encode part of a puzzle's state), their move tables,
 * pattern databases and a generic IDA* search.
 */
import type { Move, Puzzle } from '../../engine';
import { gripAxes } from '../../engine';
import { type Arrangement, type Orbit, applyOrbitMove } from './model';

// ---- ranking helpers ----------------------------------------------------------------

const FACT = [1];
for (let i = 1; i <= 13; i++) FACT.push(FACT[i - 1] * i);

export function binom(n: number, k: number): number {
  if (k < 0 || k > n) return 0;
  let r = 1;
  for (let i = 0; i < k; i++) r = (r * (n - i)) / (i + 1);
  return Math.round(r);
}

/** Lehmer rank of a permutation of 0..n-1 given as values (any distinct small ints ranked by order). */
export function rankPerm(vals: ArrayLike<number>): number {
  const n = vals.length;
  let r = 0;
  for (let i = 0; i < n; i++) {
    let c = 0;
    for (let j = i + 1; j < n; j++) if (vals[j] < vals[i]) c++;
    r += c * FACT[n - 1 - i];
  }
  return r;
}

export function unrankPerm(r: number, n: number): number[] {
  const pool = Array.from({ length: n }, (_, i) => i);
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    const f = FACT[n - 1 - i];
    const q = Math.floor(r / f);
    r -= q * f;
    out.push(pool.splice(q, 1)[0]);
  }
  return out;
}

// ---- coordinates --------------------------------------------------------------------

export interface CoordDef {
  size: number;
  encode(a: Arrangement): number;
  /** Some arrangement with this coordinate (other parts arbitrary but valid for the orbit). */
  decode(i: number): Arrangement;
}

function blank(n: number): Arrangement {
  return { perm: new Int32Array(n).map((_, i) => i), ori: new Int32Array(n) };
}

/** Orientation of all n pieces (base k). With `constrained`, the last is implied by sum ≡ 0 mod k. */
export function oriCoord(n: number, k: number, constrained: boolean): CoordDef {
  const m = constrained ? n - 1 : n;
  return {
    size: k ** m,
    encode: (a) => {
      let r = 0;
      for (let i = 0; i < m; i++) r = r * k + a.ori[i];
      return r;
    },
    decode: (r) => {
      const a = blank(n);
      let sum = 0;
      for (let i = m - 1; i >= 0; i--) {
        a.ori[i] = r % k;
        sum += a.ori[i];
        r = Math.floor(r / k);
      }
      if (constrained) a.ori[n - 1] = (k - (sum % k)) % k;
      return a;
    },
  };
}

/** Permutation of the pieces `pieces` among local slots `positions` (they must stay there). */
export function permCoord(n: number, positions: number[], pieces: number[]): CoordDef {
  const pieceRank = new Map<number, number>();
  pieces.forEach((x, i) => pieceRank.set(x, i));
  const others = Array.from({ length: n }, (_, i) => i).filter((i) => !pieces.includes(i));
  const freePos = Array.from({ length: n }, (_, i) => i).filter((i) => !positions.includes(i));
  const t = positions.length;
  const vals = new Int32Array(t);
  return {
    size: FACT[t],
    encode: (a) => {
      for (let i = 0; i < t; i++) vals[i] = pieceRank.get(a.perm[positions[i]]) ?? -1;
      return rankPerm(vals);
    },
    decode: (r) => {
      const a = blank(n);
      const pr = unrankPerm(r, t);
      positions.forEach((pos, i) => (a.perm[pos] = pieces[pr[i]]));
      freePos.forEach((pos, i) => (a.perm[pos] = others[i]));
      return a;
    },
  };
}

/** Which local slots hold any of `tracked` pieces (unordered): C(n, t) values. */
export function comboCoord(n: number, tracked: number[]): CoordDef {
  const t = tracked.length;
  const isT = new Uint8Array(n);
  for (const x of tracked) isT[x] = 1;
  const others = Array.from({ length: n }, (_, i) => i).filter((i) => !isT[i]);
  return {
    size: binom(n, t),
    encode: (a) => {
      // Rank of the occupied-position set in colex order.
      let r = 0;
      let c = 0;
      for (let i = 0; i < n; i++) {
        if (isT[a.perm[i]]) {
          c++;
          r += binom(i, c);
        }
      }
      return r;
    },
    decode: (r) => {
      const a = blank(n);
      let c = t;
      const occ = new Uint8Array(n);
      for (let i = n - 1; i >= 0 && c > 0; i--) {
        const b = binom(i, c);
        if (r >= b) {
          r -= b;
          occ[i] = 1;
          c--;
        }
      }
      let ti = 0;
      let oi = 0;
      for (let i = 0; i < n; i++) a.perm[i] = occ[i] ? tracked[ti++] : others[oi++];
      return a;
    },
  };
}

export interface Coord {
  size: number;
  nMoves: number;
  /** table[c * nMoves + m] = coordinate after move m. */
  table: Int32Array;
  encode(a: Arrangement): number;
}

export function buildCoord(def: CoordDef, orbit: Orbit): Coord {
  const nMoves = orbit.dest.length;
  const table = new Int32Array(def.size * nMoves);
  const n = orbit.slots.length;
  const tmp: Arrangement = { perm: new Int32Array(n), ori: new Int32Array(n) };
  for (let c = 0; c < def.size; c++) {
    const a = def.decode(c);
    for (let m = 0; m < nMoves; m++) table[c * nMoves + m] = def.encode(applyOrbitMove(orbit, a, m, tmp));
  }
  return { size: def.size, nMoves, table, encode: def.encode };
}

// ---- pattern databases --------------------------------------------------------------

/**
 * Breadth-first distances over the product of coordinates (index = mixed radix, first
 * coordinate most significant) from the goal tuple. 255 = unreachable.
 */
export function buildPdb(coords: Coord[], goal: number[]): Uint8Array {
  const sizes = coords.map((c) => c.size);
  const total = sizes.reduce((a, b) => a * b, 1);
  const nMoves = coords[0].nMoves;
  const nc = coords.length;
  const dist = new Uint8Array(total).fill(255);
  const start = goal.reduce((acc, v, i) => acc * sizes[i] + v, 0);
  dist[start] = 0;
  // One flat queue: every state is pushed once, in distance order.
  const queue = new Int32Array(total);
  queue[0] = start;
  let head = 0;
  let tail = 1;
  const vals = new Int32Array(nc);
  const tables = coords.map((c) => c.table);
  if (nc === 2) {
    // Level by level; once the frontier outgrows the unknown states, each unknown state looks
    // for a neighbour on the current level instead (move sets here are closed under inverses).
    const [t0, t1] = tables;
    const [s0, s1] = sizes;
    let known = 1;
    let last = 1;
    for (let d = 0; known < total; d++) {
      const nd = d + 1;
      let added = 0;
      // Backward costs at most nMoves per unknown state (unreachable ones included), forward
      // nMoves per frontier state.
      const forward = total - known > last;
      for (let a = 0, x = 0; a < s0; a++) {
        const b0 = a * nMoves;
        for (let b = 0; b < s1; b++, x++) {
          if (forward ? dist[x] !== d : dist[x] !== 255) continue;
          const b1 = b * nMoves;
          for (let m = 0; m < nMoves; m++) {
            const y = t0[b0 + m] * s1 + t1[b1 + m];
            if (forward) {
              if (dist[y] === 255) {
                dist[y] = nd;
                added++;
              }
            } else if (dist[y] === d) {
              dist[x] = nd;
              added++;
              break;
            }
          }
        }
      }
      if (!added) break;
      known += added;
      last = added;
    }
    return dist;
  }
  if (nc === 3) {
    // As above, with three coordinates.
    const [t0, t1, t2] = tables;
    const [s0, s1, s2] = sizes;
    let known = 1;
    let last = 1;
    for (let d = 0; known < total; d++) {
      const nd = d + 1;
      let added = 0;
      const forward = total - known > last;
      for (let a = 0, x = 0; a < s0; a++) {
        const r0 = a * nMoves;
        for (let b = 0; b < s1; b++) {
          const r1 = b * nMoves;
          for (let c = 0; c < s2; c++, x++) {
            if (forward ? dist[x] !== d : dist[x] !== 255) continue;
            const r2 = c * nMoves;
            for (let m = 0; m < nMoves; m++) {
              const y = (t0[r0 + m] * s1 + t1[r1 + m]) * s2 + t2[r2 + m];
              if (forward) {
                if (dist[y] === 255) {
                  dist[y] = nd;
                  added++;
                }
              } else if (dist[y] === d) {
                dist[x] = nd;
                added++;
                break;
              }
            }
          }
        }
      }
      if (!added) break;
      known += added;
      last = added;
    }
    return dist;
  }
  // Same, for any number of coordinates: forward from the queue, then backward scans.
  let known = 1;
  let last = 1;
  for (let d = 0; known < total; d++) {
    const nd = d + 1;
    const before = tail;
    if (total - known > last) {
      for (; head < before; head++) {
        let x = queue[head];
        for (let i = nc - 1; i >= 0; i--) {
          const q = (x / sizes[i]) | 0;
          vals[i] = (x - q * sizes[i]) * nMoves;
          x = q;
        }
        for (let m = 0; m < nMoves; m++) {
          let y = 0;
          for (let i = 0; i < nc; i++) y = y * sizes[i] + tables[i][vals[i] + m];
          if (dist[y] === 255) {
            dist[y] = nd;
            queue[tail++] = y;
          }
        }
      }
    } else {
      for (let x0 = 0; x0 < total; x0++) {
        if (dist[x0] !== 255) continue;
        let x = x0;
        for (let i = nc - 1; i >= 0; i--) {
          const q = (x / sizes[i]) | 0;
          vals[i] = (x - q * sizes[i]) * nMoves;
          x = q;
        }
        for (let m = 0; m < nMoves; m++) {
          let y = 0;
          for (let i = 0; i < nc; i++) y = y * sizes[i] + tables[i][vals[i] + m];
          if (dist[y] === d) {
            queue[tail++] = x0;
            break;
          }
        }
      }
      // Mark after the scan, so states found on this level don't count as level d.
      for (let q = before; q < tail; q++) dist[queue[q]] = nd;
      head = tail;
    }
    if (tail === before) break;
    known += tail - before;
    last = tail - before;
  }
  return dist;
}

// ---- IDA* ---------------------------------------------------------------------------

export interface Pdb {
  /** Indices into the search's coordinate list. */
  coords: number[];
  dist: Uint8Array;
}

export interface SearchSpace {
  coords: Coord[];
  pdbs: Pdb[];
  moves: Move[];
  /** May move j follow move i? (no same grip twice, canonical order on commuting axes). */
  follow: Uint8Array;
}

/** follow[i * n + j]: move j may come right after move i. Index n = "no previous move". */
export function followTable(p: Puzzle, moves: Move[]): Uint8Array {
  const axes = gripAxes(p);
  const n = moves.length;
  const t = new Uint8Array((n + 1) * n);
  for (let i = 0; i <= n; i++) {
    for (let j = 0; j < n; j++) {
      if (i === n) {
        t[i * n + j] = 1;
        continue;
      }
      const a = moves[i].grip;
      const b = moves[j].grip;
      if (a === b) continue;
      if (axes[a] === axes[b] && b < a) continue;
      t[i * n + j] = 1;
    }
  }
  return t;
}

export function heuristic(sp: SearchSpace, vals: ArrayLike<number>): number {
  let h = 0;
  for (const pdb of sp.pdbs) {
    let idx = 0;
    for (const ci of pdb.coords) idx = idx * sp.coords[ci].size + vals[ci];
    const d = pdb.dist[idx];
    if (d > h) h = d;
  }
  return h;
}

export class Aborted extends Error {
  constructor() {
    super('Solve cancelled');
    this.name = 'AbortError';
  }
}

/**
 * Iterative-deepening A*: shortest move-index sequence taking `start` to h = 0 with every
 * coordinate at its goal value. Returns null if none within maxDepth.
 */
export function idaStar(
  sp: SearchSpace,
  start: number[],
  goal: number[],
  maxDepth: number,
  check?: () => void,
): number[] | null {
  const nc = sp.coords.length;
  const n = sp.moves.length;
  const path: number[] = [];
  const stack: Int32Array[] = [];
  for (let d = 0; d <= maxDepth + 1; d++) stack.push(new Int32Array(nc));
  stack[0].set(start);
  let nodes = 0;
  const isGoal = (v: Int32Array) => {
    for (let i = 0; i < nc; i++) if (v[i] !== goal[i]) return false;
    return true;
  };
  const dfs = (depth: number, bound: number, prev: number): boolean => {
    const v = stack[depth];
    const h = heuristic(sp, v);
    if (h === 0 && isGoal(v)) return true;
    if (depth + h > bound) return false;
    if (++nodes % 65536 === 0) check?.();
    const nv = stack[depth + 1];
    for (let m = 0; m < n; m++) {
      if (!sp.follow[prev * n + m]) continue;
      for (let i = 0; i < nc; i++) nv[i] = sp.coords[i].table[v[i] * n + m];
      path.push(m);
      if (dfs(depth + 1, bound, m)) return true;
      path.pop();
    }
    return false;
  };
  for (let bound = heuristic(sp, stack[0]); bound <= maxDepth; bound++) {
    if (dfs(0, bound, n)) return path;
  }
  return null;
}
