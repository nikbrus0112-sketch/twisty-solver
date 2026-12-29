/**
 * Fast Kociemba two-phase solver for the 3×3×3 on the cubie level.
 *
 * Works on a 54-facelet cube in the standard URFDLB layout (values 0..5 = U R F D L B).
 * Tables (move tables and four ~1M-entry pruning tables) are built once on first use by
 * breadth-first search over coordinates, which takes ~150 ms. Each solve then searches six
 * directions at once (the cube, two diagonal re-orientations, and the inverse of each),
 * which finds 20-move solutions in a few milliseconds on average.
 */

// ---- cubie level ---------------------------------------------------------------------

/** Corner and edge arrangement: cp[i] = corner in position i, co = its twist, etc. */
export interface Cubie {
  cp: Int8Array;
  co: Int8Array;
  ep: Int8Array;
  eo: Int8Array;
}

const U = 0;
const R = 1;
const F = 2;
const D = 3;
const L = 4;
const B = 5;

// Facelet index = face * 9 + (row * 3 + col), faces U R F D L B.
const f = (face: number, k: number) => face * 9 + k - 1;
const CORNER_FACELETS = [
  [f(U, 9), f(R, 1), f(F, 3)],
  [f(U, 7), f(F, 1), f(L, 3)],
  [f(U, 1), f(L, 1), f(B, 3)],
  [f(U, 3), f(B, 1), f(R, 3)],
  [f(D, 3), f(F, 9), f(R, 7)],
  [f(D, 1), f(L, 9), f(F, 7)],
  [f(D, 7), f(B, 9), f(L, 7)],
  [f(D, 9), f(R, 9), f(B, 7)],
];
const CORNER_COLORS = [
  [U, R, F],
  [U, F, L],
  [U, L, B],
  [U, B, R],
  [D, F, R],
  [D, L, F],
  [D, B, L],
  [D, R, B],
];
const EDGE_FACELETS = [
  [f(U, 6), f(R, 2)],
  [f(U, 8), f(F, 2)],
  [f(U, 4), f(L, 2)],
  [f(U, 2), f(B, 2)],
  [f(D, 6), f(R, 8)],
  [f(D, 2), f(F, 8)],
  [f(D, 4), f(L, 8)],
  [f(D, 8), f(B, 8)],
  [f(F, 6), f(R, 4)],
  [f(F, 4), f(L, 6)],
  [f(B, 6), f(L, 4)],
  [f(B, 4), f(R, 6)],
];
const EDGE_COLORS = [
  [U, R],
  [U, F],
  [U, L],
  [U, B],
  [D, R],
  [D, F],
  [D, L],
  [D, B],
  [F, R],
  [F, L],
  [B, L],
  [B, R],
];

const cubie = (cp: number[], co: number[], ep: number[], eo: number[]): Cubie => ({
  cp: Int8Array.from(cp),
  co: Int8Array.from(co),
  ep: Int8Array.from(ep),
  eo: Int8Array.from(eo),
});

const Z8 = [0, 0, 0, 0, 0, 0, 0, 0];
const Z12 = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
// Basic clockwise quarter turns, in face order U R F D L B.
const BASIC: Cubie[] = [
  cubie([3, 0, 1, 2, 4, 5, 6, 7], Z8, [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11], Z12),
  cubie([4, 1, 2, 0, 7, 5, 6, 3], [2, 0, 0, 1, 1, 0, 0, 2], [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0], Z12),
  cubie([1, 5, 2, 3, 0, 4, 6, 7], [1, 2, 0, 0, 2, 1, 0, 0], [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11], [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0]),
  cubie([0, 1, 2, 3, 5, 6, 7, 4], Z8, [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11], Z12),
  cubie([0, 2, 6, 3, 4, 1, 5, 7], [0, 1, 2, 0, 0, 2, 1, 0], [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11], Z12),
  cubie([0, 1, 3, 7, 4, 5, 2, 6], [0, 0, 1, 2, 0, 0, 2, 1], [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7], [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1]),
];

/** out = a * b (apply a, then b). */
function multiply(a: Cubie, b: Cubie, out: Cubie): Cubie {
  for (let i = 0; i < 8; i++) {
    out.cp[i] = a.cp[b.cp[i]];
    out.co[i] = (a.co[b.cp[i]] + b.co[i]) % 3;
  }
  for (let i = 0; i < 12; i++) {
    out.ep[i] = a.ep[b.ep[i]];
    out.eo[i] = (a.eo[b.ep[i]] + b.eo[i]) & 1;
  }
  return out;
}

const blankCubie = (): Cubie => cubie(Z8, Z8, Z12, Z12);
const solvedCubie = (): Cubie => cubie([0, 1, 2, 3, 4, 5, 6, 7], Z8, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], Z12);
const copyCubie = (c: Cubie): Cubie => ({ cp: c.cp.slice(), co: c.co.slice(), ep: c.ep.slice(), eo: c.eo.slice() });

/** The 18 moves: index = face * 3 + (amount - 1). */
const MOVES: Cubie[] = [];
for (let face = 0; face < 6; face++) {
  let cur = BASIC[face];
  for (let a = 1; a <= 3; a++) {
    MOVES.push(cur);
    cur = multiply(cur, BASIC[face], blankCubie());
  }
}
/** Phase-2 moves (U, D any; R, F, L, B half turns) as indices into MOVES. */
const P2_MOVES = [0, 1, 2, 4, 7, 9, 10, 11, 13, 16];
const N1 = 18;
const N2 = P2_MOVES.length;

/** Cubie arrangement of a 54-facelet cube (values 0..5 = U R F D L B). Throws if invalid. */
export function faceletsToCubie(fc: ArrayLike<number>): Cubie {
  const c = blankCubie();
  const seenC = new Uint8Array(8);
  for (let i = 0; i < 8; i++) {
    const fl = CORNER_FACELETS[i];
    let ori = 0;
    while (ori < 3 && fc[fl[ori]] !== U && fc[fl[ori]] !== D) ori++;
    if (ori === 3) throw new Error('3×3×3: a corner has no U/D color');
    const c1 = fc[fl[(ori + 1) % 3]];
    const c2 = fc[fl[(ori + 2) % 3]];
    const j = CORNER_COLORS.findIndex((cc) => cc[1] === c1 && cc[2] === c2);
    if (j < 0 || seenC[j]++) throw new Error('3×3×3: corners do not match a real cube');
    c.cp[i] = j;
    c.co[i] = ori;
  }
  const seenE = new Uint8Array(12);
  for (let i = 0; i < 12; i++) {
    const a = fc[EDGE_FACELETS[i][0]];
    const b = fc[EDGE_FACELETS[i][1]];
    let found = false;
    for (let j = 0; j < 12 && !found; j++) {
      if (EDGE_COLORS[j][0] === a && EDGE_COLORS[j][1] === b) {
        c.ep[i] = j;
        c.eo[i] = 0;
        found = true;
      } else if (EDGE_COLORS[j][0] === b && EDGE_COLORS[j][1] === a) {
        c.ep[i] = j;
        c.eo[i] = 1;
        found = true;
      }
      if (found && seenE[j]++) throw new Error('3×3×3: edges do not match a real cube');
    }
    if (!found) throw new Error('3×3×3: edges do not match a real cube');
  }
  return c;
}

function permParity(p: Int8Array): number {
  let x = 0;
  for (let i = 0; i < p.length; i++) for (let j = i + 1; j < p.length; j++) if (p[j] < p[i]) x ^= 1;
  return x;
}

/** Right parities: corner/edge permutation parity equal, twist ≡ 0 mod 3, flip even. */
export function cubieSolvable(c: Cubie): boolean {
  let tw = 0;
  let fl = 0;
  for (let i = 0; i < 8; i++) tw += c.co[i];
  for (let i = 0; i < 12; i++) fl += c.eo[i];
  return tw % 3 === 0 && fl % 2 === 0 && permParity(c.cp) === permParity(c.ep);
}

function invertCubie(c: Cubie): Cubie {
  const o = blankCubie();
  for (let i = 0; i < 8; i++) {
    o.cp[c.cp[i]] = i;
    o.co[c.cp[i]] = (3 - c.co[i]) % 3;
  }
  for (let i = 0; i < 12; i++) {
    o.ep[c.ep[i]] = i;
    o.eo[c.ep[i]] = c.eo[i];
  }
  return o;
}

// ---- coordinates ----------------------------------------------------------------------

const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320];
const C = (n: number, k: number): number => {
  if (k < 0 || k > n) return 0;
  let r = 1;
  for (let i = 0; i < k; i++) r = (r * (n - i)) / (i + 1);
  return Math.round(r);
};
const BINOM: number[][] = Array.from({ length: 12 }, (_, n) => Array.from({ length: 5 }, (_, k) => C(n, k)));

const getTwist = (c: Cubie) => {
  let r = 0;
  for (let i = 0; i < 7; i++) r = r * 3 + c.co[i];
  return r;
};
function setTwist(c: Cubie, r: number) {
  let s = 0;
  for (let i = 6; i >= 0; i--) {
    c.co[i] = r % 3;
    s += c.co[i];
    r = (r / 3) | 0;
  }
  c.co[7] = (3 - (s % 3)) % 3;
}
const getFlip = (c: Cubie) => {
  let r = 0;
  for (let i = 0; i < 11; i++) r = r * 2 + c.eo[i];
  return r;
};
function setFlip(c: Cubie, r: number) {
  let s = 0;
  for (let i = 10; i >= 0; i--) {
    c.eo[i] = r & 1;
    s += c.eo[i];
    r >>= 1;
  }
  c.eo[11] = s & 1;
}
/** Positions of the four E-slice edges (8..11), colex rank; solved = 494. */
const getSlice = (c: Cubie) => {
  let r = 0;
  let k = 0;
  for (let i = 0; i < 12; i++) if (c.ep[i] >= 8) r += BINOM[i][++k];
  return r;
};
function setSlice(c: Cubie, r: number) {
  let k = 4;
  let s = 8;
  let o = 0;
  const occ = new Uint8Array(12);
  for (let i = 11; i >= 0 && k > 0; i--) {
    if (r >= BINOM[i][k]) {
      r -= BINOM[i][k];
      occ[i] = 1;
      k--;
    }
  }
  for (let i = 0; i < 12; i++) c.ep[i] = occ[i] ? s++ : o++;
}
const SLICE_GOAL = 494;

function rank(vals: Int8Array, from: number, n: number): number {
  let r = 0;
  for (let i = 0; i < n; i++) {
    let x = 0;
    const v = vals[from + i];
    for (let j = i + 1; j < n; j++) if (vals[from + j] < v) x++;
    r += x * FACT[n - 1 - i];
  }
  return r;
}
function unrank(r: number, n: number, out: Int8Array, from: number, offset: number) {
  const pool: number[] = [];
  for (let i = 0; i < n; i++) pool.push(i + offset);
  for (let i = 0; i < n; i++) {
    const fct = FACT[n - 1 - i];
    const q = (r / fct) | 0;
    r -= q * fct;
    out[from + i] = pool.splice(q, 1)[0];
  }
}

// ---- tables ---------------------------------------------------------------------------

interface Tables {
  twistMove: Uint16Array;
  flipMove: Uint16Array;
  sliceMove: Uint16Array;
  cpMove: Uint16Array;
  epMove: Uint16Array;
  spMove: Uint8Array;
  pTwist: Int8Array; // twist * 495 + slice
  pFlip: Int8Array; // flip * 495 + slice
  pCp: Int8Array; // cp * 24 + sp
  pEp: Int8Array; // ep * 24 + sp
}

let TABLES: Tables | null = null;

function moveTable(size: number, moves: number[], set: (c: Cubie, i: number) => void, get: (c: Cubie) => number, base: () => Cubie) {
  const t = new Uint16Array(size * moves.length);
  const c = base();
  const out = blankCubie();
  for (let i = 0; i < size; i++) {
    set(c, i);
    for (let m = 0; m < moves.length; m++) t[i * moves.length + m] = get(multiply(c, MOVES[moves[m]], out));
  }
  return t;
}

/**
 * Distances over coordinate pairs, level by level. Early levels expand the frontier forward;
 * once over half the states are known it is cheaper to go backward: each unknown state looks
 * for any neighbour on the current level (the move set is closed under inverses) and stops at
 * the first one.
 */
function pruneTable(sizeA: number, sizeB: number, moveA: Uint16Array, moveB: Uint16Array, nMoves: number, goal: number): Int8Array {
  const n = sizeA * sizeB;
  const dist = new Int8Array(n).fill(-1);
  dist[goal] = 0;
  let known = 1;
  for (let d = 0; known < n; d++) {
    const nd = d + 1;
    let added = 0;
    if (known < n / 2) {
      for (let a = 0, x = 0; a < sizeA; a++) {
        const rowA = a * nMoves;
        for (let b = 0; b < sizeB; b++, x++) {
          if (dist[x] !== d) continue;
          const rowB = b * nMoves;
          for (let m = 0; m < nMoves; m++) {
            const y = moveA[rowA + m] * sizeB + moveB[rowB + m];
            if (dist[y] < 0) {
              dist[y] = nd;
              added++;
            }
          }
        }
      }
    } else {
      for (let a = 0, x = 0; a < sizeA; a++) {
        const rowA = a * nMoves;
        for (let b = 0; b < sizeB; b++, x++) {
          if (dist[x] >= 0) continue;
          const rowB = b * nMoves;
          for (let m = 0; m < nMoves; m++) {
            if (dist[moveA[rowA + m] * sizeB + moveB[rowB + m]] === d) {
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
  }
  return dist;
}

/**
 * Move table of the rank of a permutation of `n` pieces in slots 0..n-1 under the phase-2
 * moves (which keep those slots among themselves), without building cubies.
 */
function permMoveTable(n: number, perm: (m: number) => Int8Array, from: number): Uint16Array {
  const size = FACT[n];
  const nm = P2_MOVES.length;
  const t = new Uint16Array(size * nm);
  const mp = P2_MOVES.map((m) => perm(m).slice(from, from + n).map((x) => x - from));
  const w = Int32Array.from({ length: n }, (_, i) => FACT[n - 1 - i]);
  const cur = new Int8Array(n);
  const used = new Uint8Array(n);
  for (let r = 0; r < size; r++) {
    // Unrank r (Lehmer code) into cur.
    used.fill(0);
    let rest = r;
    for (let i = 0; i < n; i++) {
      let q = (rest / w[i]) | 0;
      rest -= q * w[i];
      let v = 0;
      for (; ; v++) if (!used[v] && q-- === 0) break;
      used[v] = 1;
      cur[i] = v;
    }
    // Rank of cur after each move: Lehmer digit = value minus smaller values already seen.
    for (let m = 0; m < nm; m++) {
      const b = mp[m];
      let k = 0;
      let mask = 0;
      for (let i = 0; i < n; i++) {
        const v = cur[b[i]];
        k += (v - POP8[mask & ((1 << v) - 1)]) * w[i];
        mask |= 1 << v;
      }
      t[r * nm + m] = k;
    }
  }
  return t;
}

const POP8 = new Uint8Array(256);
for (let i = 1; i < 256; i++) POP8[i] = POP8[i >> 1] + (i & 1);

const ALL18 = Array.from({ length: 18 }, (_, i) => i);

function tables(): Tables {
  if (TABLES) return TABLES;
  const twistMove = moveTable(2187, ALL18, setTwist, getTwist, solvedCubie);
  const flipMove = moveTable(2048, ALL18, setFlip, getFlip, solvedCubie);
  const sliceMove = moveTable(495, ALL18, setSlice, getSlice, solvedCubie);
  const cpMove = permMoveTable(8, (m) => MOVES[m].cp, 0);
  const epMove = permMoveTable(8, (m) => MOVES[m].ep, 0);
  const spMove8 = moveTable(
    24,
    P2_MOVES,
    (c, i) => unrank(i, 4, c.ep, 8, 8),
    (c) => rank(c.ep, 8, 4),
    solvedCubie,
  );
  const spMove = Uint8Array.from(spMove8);
  TABLES = {
    twistMove,
    flipMove,
    sliceMove,
    cpMove,
    epMove,
    spMove,
    pTwist: pruneTable(2187, 495, twistMove, sliceMove, N1, SLICE_GOAL),
    pFlip: pruneTable(2048, 495, flipMove, sliceMove, N1, SLICE_GOAL),
    pCp: pruneTable(40320, 24, cpMove, spMove8, N2, 0),
    pEp: pruneTable(40320, 24, epMove, spMove8, N2, 0),
  };
  return TABLES;
}

/** Build the tables now (e.g. in a worker before the first solve). */
export function warmTwoPhase(): void {
  tables();
}

// ---- re-orientation of a facelet cube -----------------------------------------------------

/** Facelet geometry: position (x, y, z in -1..1) and outward normal. */
const GEOM: { pos: number[]; nrm: number[] }[] = [];
{
  // [normal, row direction (down the face), column direction (left to right)] seen from outside.
  const frames: [number[], number[], number[], number[]][] = [
    // face: normal, origin (row 0 col 0 position), row step, col step
    [[0, 1, 0], [-1, 1, -1], [0, 0, 1], [1, 0, 0]], // U: back row first
    [[1, 0, 0], [1, 1, 1], [0, -1, 0], [0, 0, -1]], // R
    [[0, 0, 1], [-1, 1, 1], [0, -1, 0], [1, 0, 0]], // F
    [[0, -1, 0], [-1, -1, 1], [0, 0, -1], [1, 0, 0]], // D: front row first
    [[-1, 0, 0], [-1, 1, -1], [0, -1, 0], [0, 0, 1]], // L
    [[0, 0, -1], [1, 1, -1], [0, -1, 0], [-1, 0, 0]], // B
  ];
  for (const [nrm, o, rs, cs] of frames) {
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 3; c++) GEOM.push({ pos: [0, 1, 2].map((k) => o[k] + r * rs[k] + c * cs[k]), nrm });
    }
  }
}
/** Face index by outward normal. */
const faceOfNormal = (n: number[]) => GEOM.findIndex((g) => g.nrm[0] === n[0] && g.nrm[1] === n[1] && g.nrm[2] === n[2]) / 9;

interface Orientation {
  /** rotated[i] = original[src[i]]. */
  src: Int32Array;
  /** Face move in the rotated frame -> face in the original frame. */
  faceBack: number[];
}

/** Rotation (x, y, z) -> (z, x, y) applied k times: a 120° turn about the UFR-DBL... diagonal. */
function orientation(k: number): Orientation {
  const rot = (v: number[], times: number) => {
    let w = v;
    for (let t = 0; t < times; t++) w = [w[2], w[0], w[1]];
    return w;
  };
  const key = (p: number[], n: number[]) => `${p.join(',')}|${n.join(',')}`;
  const index = new Map<string, number>();
  GEOM.forEach((g, i) => index.set(key(g.pos, g.nrm), i));
  // The rotated cube shows at facelet i what the original showed at rot^-1(i).
  const src = new Int32Array(54);
  GEOM.forEach((g, i) => {
    const j = index.get(key(rot(g.pos, 3 - k), rot(g.nrm, 3 - k)));
    src[i] = j!;
  });
  // Turning face F' (normal n) of the rotated view turns the original face with normal rot^-1(n).
  const faceBack = [0, 1, 2, 3, 4, 5].map((fc) => faceOfNormal(rot(GEOM[fc * 9].nrm, 3 - k)));
  return { src, faceBack };
}
const ORIENTATIONS = [0, 1, 2].map(orientation);

// ---- search ---------------------------------------------------------------------------

/** Moves as indices 0..17 (face * 3 + amount - 1). */
export type TwoPhaseMove = number;

export interface TwoPhaseOptions {
  /** Stop as soon as a solution of at most this many moves is found (default 20). */
  target?: number;
  /** Stop improving after this many ms once some solution exists (default 100). */
  budgetMs?: number;
  /** Called now and then; may throw to abort. */
  check?: () => void;
}

const AXIS = [0, 1, 2, 0, 1, 2];

class Search {
  readonly t = tables();
  best: number[] | null = null;
  bestLen = 99;
  stop = false;
  nodes = 0;
  readonly path = new Int32Array(32);
  readonly path2 = new Int32Array(32);
  start: Cubie = solvedCubie();
  variant = 0;
  readonly tmp = [blankCubie(), blankCubie()];
  t0 = performance.now();

  constructor(
    readonly target: number,
    readonly budget: number,
    readonly check: (() => void) | undefined,
    readonly onFound: (variant: number, moves: number[]) => void,
  ) {}

  /** Phase-1 search to exactly `togo` more moves. */
  p1(tw: number, fl: number, sl: number, depth: number, togo: number, prevFace: number): void {
    const t = this.t;
    if (togo === 0) {
      if (tw === 0 && fl === 0 && sl === SLICE_GOAL) {
        // A G1 last move means a shorter phase 1 already reached here.
        const last = depth > 0 ? this.path[depth - 1] : -1;
        if (last >= 0 && (AXIS[(last / 3) | 0] === 0 || last % 3 === 1)) return;
        this.phase2(depth);
      }
      return;
    }
    if ((++this.nodes & 0xfff) === 0) {
      this.check?.();
      if (this.best && performance.now() - this.t0 > this.budget) this.stop = true;
    }
    for (let face = 0; face < 6; face++) {
      if (face === prevFace || (prevFace >= 0 && AXIS[face] === AXIS[prevFace] && face < prevFace)) continue;
      for (let a = 0; a < 3; a++) {
        const m = face * 3 + a;
        const ntw = t.twistMove[tw * 18 + m];
        const nfl = t.flipMove[fl * 18 + m];
        const nsl = t.sliceMove[sl * 18 + m];
        if (t.pTwist[ntw * 495 + nsl] >= togo || t.pFlip[nfl * 495 + nsl] >= togo) continue;
        this.path[depth] = m;
        this.p1(ntw, nfl, nsl, depth + 1, togo - 1, face);
        if (this.stop) return;
      }
    }
  }

  phase2(d1: number) {
    const limit = Math.min(this.bestLen - 1 - d1, 12);
    if (limit < 0) return;
    const t = this.t;
    let c = this.start;
    for (let i = 0; i < d1; i++) c = multiply(c, MOVES[this.path[i]], this.tmp[i & 1]);
    const cp = rank(c.cp, 0, 8);
    const ep = rank(c.ep, 0, 8);
    const sp = rank(c.ep, 8, 4);
    const h = Math.max(t.pCp[cp * 24 + sp], t.pEp[ep * 24 + sp]);
    if (h > limit) return;
    const lastFace = d1 > 0 ? (this.path[d1 - 1] / 3) | 0 : -1;
    for (let d2 = h; d2 <= limit; d2++) {
      if (this.p2(cp, ep, sp, 0, d2, lastFace)) {
        const moves: number[] = [];
        for (let i = 0; i < d1; i++) moves.push(this.path[i]);
        for (let i = 0; i < d2; i++) moves.push(P2_MOVES[this.path2[i]]);
        this.bestLen = d1 + d2;
        this.best = moves;
        this.onFound(this.variant, moves);
        if (this.bestLen <= this.target) this.stop = true;
        return;
      }
    }
  }

  p2(cp: number, ep: number, sp: number, depth: number, togo: number, prevFace: number): boolean {
    if (togo === 0) return cp === 0 && ep === 0 && sp === 0;
    if ((++this.nodes & 0xfff) === 0) {
      this.check?.();
      if (this.best && performance.now() - this.t0 > this.budget) this.stop = true;
    }
    if (this.stop) return false;
    const t = this.t;
    for (let k = 0; k < N2; k++) {
      const m = P2_MOVES[k];
      const face = (m / 3) | 0;
      if (face === prevFace || (prevFace >= 0 && AXIS[face] === AXIS[prevFace] && face < prevFace)) continue;
      const ncp = t.cpMove[cp * N2 + k];
      const nep = t.epMove[ep * N2 + k];
      const nsp = t.spMove[sp * N2 + k];
      if (Math.max(t.pCp[ncp * 24 + nsp], t.pEp[nep * 24 + nsp]) >= togo) continue;
      this.path2[depth] = k;
      if (this.p2(ncp, nep, nsp, depth + 1, togo - 1, face)) return true;
    }
    return false;
  }
}

/** Face moves as [face (0..5 = U R F D L B), amount 1..3]. */
export type FaceMove = [number, number];

/**
 * Solve a 54-facelet cube (values 0..5 = U R F D L B; centers must be home). Returns face
 * moves. Throws if the cube is not solvable.
 */
export function solveFacelets(fc: ArrayLike<number>, opts: TwoPhaseOptions = {}): FaceMove[] {
  const target = opts.target ?? 20;
  const budget = opts.budgetMs ?? 100;
  const base = faceletsToCubie(fc);
  if (!cubieSolvable(base)) throw new Error('This position cannot be solved (is the puzzle assembled correctly?)');
  // Six directions: three re-orientations, each as is and inverted.
  const starts: { c: Cubie; o: Orientation; inv: boolean }[] = [];
  for (const o of ORIENTATIONS) {
    const rfc = new Uint8Array(54);
    for (let i = 0; i < 54; i++) rfc[i] = fc[o.src[i]];
    // Recolor so each face's center color names that face.
    const name = new Uint8Array(6);
    for (let face = 0; face < 6; face++) name[rfc[face * 9 + 4]] = face;
    for (let i = 0; i < 54; i++) rfc[i] = name[rfc[i]];
    const c = faceletsToCubie(rfc);
    starts.push({ c, o, inv: false }, { c: invertCubie(c), o, inv: true });
  }
  let result: FaceMove[] | null = null;
  const search = new Search(target, budget, opts.check, (v, moves) => {
    const s = starts[v];
    let seq = moves.map((m): FaceMove => [s.o.faceBack[(m / 3) | 0], (m % 3) + 1]);
    if (s.inv) seq = seq.reverse().map(([fc2, a]) => [fc2, 4 - a]);
    result = seq;
  });
  const coords = starts.map((s) => {
    const tw = getTwist(s.c);
    const fl = getFlip(s.c);
    const sl = getSlice(s.c);
    return { tw, fl, sl, h: Math.max(search.t.pTwist[tw * 495 + sl], search.t.pFlip[fl * 495 + sl]) };
  });
  for (let d1 = 0; d1 <= 20 && !search.stop; d1++) {
    if (d1 >= search.bestLen) break;
    for (let v = 0; v < starts.length && !search.stop; v++) {
      const k = coords[v];
      if (k.h > d1) continue;
      search.variant = v;
      search.start = starts[v].c;
      if (d1 === 0) {
        if (k.h === 0) search.phase2(0);
      } else search.p1(k.tw, k.fl, k.sl, 0, d1, -1);
    }
  }
  if (!result) throw new Error('3×3×3: no solution found');
  return result;
}

export const __internals = { faceletsToCubie, MOVES, multiply, solvedCubie, copyCubie, GEOM };
