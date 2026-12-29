import { dot } from './geom';
import type { Move, Puzzle } from './types';

/**
 * Puzzle state: state[position] = id of the sticker currently at that position.
 * The solved state is the identity. Colors follow from puzzle.stickers[id].color.
 */
export type State = Uint16Array;

export function solvedState(p: Puzzle): State {
  const s = new Uint16Array(p.stickers.length);
  for (let i = 0; i < s.length; i++) s[i] = i;
  return s;
}

// ---- permutations -------------------------------------------------------------------

const powCache = new WeakMap<Puzzle, Int32Array[][]>();

/** Permutation of grip g turned `amount` steps: perm[i] = destination of position i. */
export function gripPerm(p: Puzzle, grip: number, amount: number): Int32Array {
  let table = powCache.get(p);
  if (!table) {
    table = p.grips.map((g) => {
      const out: Int32Array[] = [];
      let cur = new Int32Array(g.perm.length);
      for (let i = 0; i < cur.length; i++) cur[i] = i;
      for (let a = 0; a < g.order; a++) {
        out.push(cur);
        const next = new Int32Array(cur.length);
        for (let i = 0; i < cur.length; i++) next[i] = g.perm[cur[i]];
        cur = next;
      }
      return out;
    });
    powCache.set(p, table);
  }
  const g = p.grips[grip];
  return table[grip][((amount % g.order) + g.order) % g.order];
}

const sparseCache = new WeakMap<Puzzle, (Int32Array | null)[][]>();

/**
 * Sparse form of grip g turned `amount` steps: positions grip.src[k] go to the returned dst[k].
 * Only the moved positions are touched, so a slice turn on a 100×100×100 costs 400 writes, not 60,000.
 */
export function gripDst(p: Puzzle, grip: number, amount: number): Int32Array {
  let table = sparseCache.get(p);
  if (!table) {
    table = p.grips.map(() => []);
    sparseCache.set(p, table);
  }
  const g = p.grips[grip];
  const a = ((amount % g.order) + g.order) % g.order;
  const row = table[grip];
  let d = row[a];
  if (!d) {
    // Index of each moved position inside src, to follow the cycle a steps.
    const at = new Map<number, number>();
    g.src.forEach((pos, k) => at.set(pos, k));
    d = new Int32Array(g.src.length);
    for (let k = 0; k < d.length; k++) {
      let k2 = k;
      for (let step = 0; step < a; step++) k2 = at.get(g.dst[k2])!;
      d[k] = g.src[k2];
    }
    row[a] = d;
  }
  return d;
}

/** Apply one move, returning a new state. */
export function applyMove(p: Puzzle, s: State, m: Move): State {
  const out = s.slice() as State;
  const src = p.grips[m.grip].src;
  const dst = gripDst(p, m.grip, m.amount);
  for (let k = 0; k < src.length; k++) out[dst[k]] = s[src[k]];
  return out;
}

/** Apply one move in place on `s`, using `tmp` (at least as long as the moved set; the state length always works) as scratch. Returns s. */
export function applyMoveInPlace(p: Puzzle, s: State, m: Move, tmp: State): State {
  const src = p.grips[m.grip].src;
  const dst = gripDst(p, m.grip, m.amount);
  for (let k = 0; k < src.length; k++) tmp[k] = s[src[k]];
  for (let k = 0; k < src.length; k++) s[dst[k]] = tmp[k];
  return s;
}

export function applyMoves(p: Puzzle, s: State, moves: Move[]): State {
  let out = s.slice() as State;
  const tmp = new Uint16Array(s.length);
  for (const m of moves) applyMoveInPlace(p, out, m, tmp);
  return out;
}

/** Solved means every face shows one color (so whole-puzzle rotations still count). */
export function isSolved(p: Puzzle, s: State): boolean {
  for (const face of p.faceStickers) {
    const c = p.stickers[s[face[0]]].color;
    for (let k = 1; k < face.length; k++) if (p.stickers[s[face[k]]].color !== c) return false;
  }
  return true;
}

/** Color index shown at each position. */
export function colors(p: Puzzle, s: State): Uint8Array {
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = p.stickers[s[i]].color;
  return out;
}

// ---- move algebra -------------------------------------------------------------------

export function invertMove(p: Puzzle, m: Move): Move {
  const o = p.grips[m.grip].order;
  return { grip: m.grip, amount: (o - m.amount) % o };
}

export function invertMoves(p: Puzzle, moves: Move[]): Move[] {
  return moves.map((m) => invertMove(p, m)).reverse();
}

const axisCache = new WeakMap<Puzzle, Int32Array>();

/** Axis id per grip: grips with parallel or opposite normals share an axis (and commute). */
export function gripAxes(p: Puzzle): Int32Array {
  let a = axisCache.get(p);
  if (!a) {
    a = new Int32Array(p.grips.length);
    const reps: number[] = [];
    p.grips.forEach((g, i) => {
      let k = reps.findIndex((r) => Math.abs(dot(p.grips[r].normal, g.normal)) > 1 - 1e-6);
      if (k < 0) {
        k = reps.length;
        reps.push(i);
      }
      a![i] = k;
    });
    axisCache.set(p, a);
  }
  return a;
}

/**
 * Cancel and merge moves: consecutive turns of the same grip combine, and turns on the
 * same axis commute so they are merged across each other. Zero turns vanish.
 */
export function simplify(p: Puzzle, moves: Move[]): Move[] {
  const axes = gripAxes(p);
  const out: Move[] = [];
  for (const m of moves) {
    if (m.amount % p.grips[m.grip].order === 0) continue;
    // Look back through the current same-axis run for the same grip.
    let merged = false;
    for (let k = out.length - 1; k >= 0 && axes[out[k].grip] === axes[m.grip]; k--) {
      if (out[k].grip === m.grip) {
        const o = p.grips[m.grip].order;
        const amt = (out[k].amount + m.amount) % o;
        if (amt === 0) out.splice(k, 1);
        else out[k] = { grip: m.grip, amount: amt };
        merged = true;
        break;
      }
    }
    if (!merged) out.push({ grip: m.grip, amount: m.amount % p.grips[m.grip].order });
  }
  // A removal can make new neighbours mergeable; repeat until stable.
  return out.length < moves.length ? simplify(p, out) : out;
}

// ---- notation -----------------------------------------------------------------------

export function formatMove(p: Puzzle, m: Move): string {
  const g = p.grips[m.grip];
  const o = g.order;
  const a = ((m.amount % o) + o) % o;
  if (o === 2) return `${g.name}2`;
  if (a === 1) return g.name;
  if (a === o - 1) return `${g.name}'`;
  if (a === 2) return `${g.name}2`;
  if (a === o - 2) return `${g.name}2'`;
  return `${g.name}${a}`;
}

export function formatMoves(p: Puzzle, moves: Move[]): string {
  return moves.map((m) => formatMove(p, m)).join(' ');
}

/**
 * Parse notation. Supports grip names (R, 2R, M, u, BR, ...), suffixes 2, ', 2', and
 * on cubes/cuboids wide turns (Rw, 3Rw, Rw2, Rw') which expand into atomic moves.
 * Throws on an unknown token.
 */
export function parseMoves(p: Puzzle, text: string): Move[] {
  const out: Move[] = [];
  for (const tok of text.trim().split(/\s+/).filter(Boolean)) out.push(...parseToken(p, tok));
  return out;
}

function parseToken(p: Puzzle, tok: string): Move[] {
  const m = /^(\d*)([A-Za-z]+?)(w?)(\d*)('?)$/.exec(tok);
  if (!m) throw new Error(`Can't read move "${tok}"`);
  const [, depthStr, base, wide, amtStr, prime] = m;
  let amount = amtStr ? Number(amtStr) : 1;
  if (prime) amount = -amount;
  if (!wide) {
    const name = depthStr + base;
    const g = p.gripByName.get(name);
    if (g === undefined) throw new Error(`Unknown move "${tok}"`);
    const o = p.grips[g].order;
    if (o === 2 && Math.abs(amount) % 2 === 1 && amtStr !== '2' && amtStr !== '') {
      throw new Error(`"${tok}": this face only turns 180°`);
    }
    // On half-turn-only faces "R" and "R2" both mean the half turn.
    if (o === 2) return [{ grip: g, amount: 1 }];
    return [{ grip: g, amount: ((amount % o) + o) % o }];
  }
  // Wide move: all grips on this face's axis within `depth` layers from the face.
  const outer = p.gripByName.get(base);
  if (outer === undefined || !p.def.dims) throw new Error(`Unknown move "${tok}"`);
  const depth = depthStr ? Number(depthStr) : 2;
  const og = p.grips[outer];
  const threshold = og.lo - (depth - 1);
  const res: Move[] = [];
  p.grips.forEach((g, i) => {
    const d = dot(g.normal, og.normal);
    if (Math.abs(d) < 1 - 1e-6) return;
    // Interval of g in og's coordinate along og.normal.
    const lo = d > 0 ? g.lo : -g.hi;
    if (lo < threshold - 1e-6) return;
    const o = g.order;
    const a = o === 2 ? 1 : (((d > 0 ? amount : -amount) % o) + o) % o;
    if (a !== 0) res.push({ grip: i, amount: a });
  });
  return res;
}

// ---- scrambling ---------------------------------------------------------------------

/** Deterministic PRNG (mulberry32). Returns floats in [0, 1). */
export function makeRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function defaultScrambleLength(p: Puzzle): number {
  const d = p.def;
  switch (d.family) {
    case 'pyraminx':
      return d.size === 3 ? 15 : 10 * d.size!;
    case 'skewb':
      return d.size === 2 ? 11 : 12 * d.size!;
    case 'megaminx':
      return d.size === 3 ? 70 : 40 * d.size!;
    default: {
      const [x, y, z] = d.dims!;
      const n = Math.max(x, y, z);
      if (x === y && y === z) return n === 2 ? 11 : n === 3 ? 25 : 20 * (n - 2);
      return Math.max(15, 6 * (x + y + z));
    }
  }
}

/** Random-move scramble that never turns the same axis twice in a row. */
export function scramble(p: Puzzle, rng: () => number = Math.random, length = defaultScrambleLength(p)): Move[] {
  const axes = gripAxes(p);
  const out: Move[] = [];
  let lastAxis = -1;
  const multiAxis = new Set(axes).size > 1;
  while (out.length < length) {
    const g = Math.floor(rng() * p.grips.length);
    if (multiAxis && axes[g] === lastAxis) continue;
    const o = p.grips[g].order;
    out.push({ grip: g, amount: 1 + Math.floor(rng() * (o - 1)) });
    lastAxis = axes[g];
  }
  return out;
}
