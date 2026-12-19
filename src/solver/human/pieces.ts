/**
 * Piece analysis for the human solver: piece kinds, orbits, interchangeable ("twin")
 * pieces, whole-puzzle rotations, per-orbit permutation parity and a position distance
 * table. Computed once per puzzle and cached.
 */
import { gripPerm, type State } from '../../engine/state';
import type { Move, Puzzle } from '../../engine/types';

export type PieceKind = 'center' | 'edge' | 'wing' | 'corner' | 'tip' | 'fixed';

export interface Analysis {
  p: Puzzle;
  /** Number of sticker positions. */
  n: number;
  /** Every atomic move (grip, amount), in a fixed order. */
  moves: Move[];
  /** Destination permutation of each move. */
  movePerm: Int32Array[];
  kinds: PieceKind[];
  /** Orbit id of each piece (pieces that can reach each other's places). -1 = never moves. */
  pieceOrbit: Int32Array;
  orbits: number[][];
  /** Orbit id of each sticker position. */
  stickerOrbit: Int32Array;
  /** Stickers with the same class can stand in for each other (identical pieces). */
  twinClass: Int32Array;
  /** Orbits whose pieces are all distinct: their permutation parity is tracked. */
  locked: number[];
  /** Bit k set = move flips the parity of orbit locked[k]. */
  moveParity: Int32Array;
  /** Whole-puzzle rotations (destination perms) that are valid solve targets. */
  rotations: Int32Array[];
  /**
   * Representative sticker of each piece: one whose position pins down the whole piece
   * (not on the axis of a turn that spins the piece in place).
   */
  rep: Int32Array;
  /** dist[a * n + b] = fewest moves to carry a sticker from position a to position b. */
  dist: Uint8Array;
}

const cache = new WeakMap<Puzzle, Analysis>();

export function analyze(p: Puzzle): Analysis {
  let a = cache.get(p);
  if (!a) {
    a = build(p);
    cache.set(p, a);
  }
  return a;
}

function build(p: Puzzle): Analysis {
  const n = p.stickers.length;
  const moves: Move[] = [];
  p.grips.forEach((g, i) => {
    for (let k = 1; k < g.order; k++) moves.push({ grip: i, amount: k });
  });
  const movePerm = moves.map((m) => gripPerm(p, m.grip, m.amount));
  const pieceOf = (pos: number) => p.stickers[pos].piece;

  // Piece orbits.
  const parent = p.pieces.map((_, i) => i);
  const find = (x: number): number => (parent[x] === x ? x : (parent[x] = find(parent[x])));
  const moving = new Uint8Array(p.pieces.length);
  for (const g of p.grips) {
    for (const pc of g.pieces) moving[pc] = 1;
    for (const s of g.stickers) parent[find(pieceOf(s))] = find(pieceOf(g.perm[s]));
  }
  const pieceOrbit = new Int32Array(p.pieces.length).fill(-1);
  const orbits: number[][] = [];
  const rootId = new Map<number, number>();
  p.pieces.forEach((_, i) => {
    if (!moving[i]) return;
    const r = find(i);
    if (!rootId.has(r)) {
      rootId.set(r, orbits.length);
      orbits.push([]);
    }
    pieceOrbit[i] = rootId.get(r)!;
    orbits[pieceOrbit[i]].push(i);
  });

  // Sticker orbits.
  const sp = Array.from({ length: n }, (_, i) => i);
  const sfind = (x: number): number => (sp[x] === x ? x : (sp[x] = sfind(sp[x])));
  for (const g of p.grips) for (const s of g.stickers) sp[sfind(s)] = sfind(g.perm[s]);
  const stickerOrbit = new Int32Array(n);
  for (let i = 0; i < n; i++) stickerOrbit[i] = sfind(i);

  // Twin classes: same piece colors, same own color, same sticker orbit.
  const pieceKey = p.pieces.map((pc) =>
    pc.stickers
      .map((s) => `${p.stickers[s].color}:${stickerOrbit[s]}`)
      .sort()
      .join(','),
  );
  const twinIds = new Map<string, number>();
  const twinClass = new Int32Array(n);
  for (let i = 0; i < n; i++) {
    const k = `${pieceKey[pieceOf(i)]}|${p.stickers[i].color}|${stickerOrbit[i]}`;
    if (!twinIds.has(k)) twinIds.set(k, twinIds.size);
    twinClass[i] = twinIds.get(k)!;
  }
  const locked: number[] = [];
  orbits.forEach((o, id) => {
    if (o.length < 2) return;
    const keys = new Set(o.map((pc) => pieceKey[pc]));
    if (keys.size === o.length) locked.push(id);
  });
  if (locked.length > 30) throw new Error('too many orbits');
  const moveParity = new Int32Array(moves.length);
  movePerm.forEach((perm, mi) => {
    const pm = new Int32Array(p.pieces.length).map((_, i) => i);
    for (let s = 0; s < n; s++) if (perm[s] !== s) pm[pieceOf(s)] = pieceOf(perm[s]);
    let mask = 0;
    locked.forEach((oid, k) => {
      if (permParity(pm, orbits[oid])) mask |= 1 << k;
    });
    moveParity[mi] = mask;
  });

  const rep = Int32Array.from(p.pieces, (pc) => {
    const spins = (x: number) =>
      movePerm.some((perm) => perm[x] === x && pc.stickers.some((y) => perm[y] !== y));
    return pc.stickers.find((x) => !spins(x)) ?? pc.stickers[0];
  });

  return {
    p,
    n,
    rep,
    moves,
    movePerm,
    kinds: classify(p),
    pieceOrbit,
    orbits,
    stickerOrbit,
    twinClass,
    locked,
    moveParity,
    rotations: findRotations(p),
    dist: distances(n, movePerm),
  };
}

/** Parity (true = odd) of the permutation pm restricted to `members` (closed under pm). */
function permParity(pm: ArrayLike<number>, members: number[]): boolean {
  const seen = new Set<number>();
  let odd = false;
  for (const start of members) {
    if (seen.has(start)) continue;
    let len = 0;
    for (let x = start; !seen.has(x); x = pm[x]) {
      seen.add(x);
      len++;
    }
    if (len % 2 === 0) odd = !odd;
  }
  return odd;
}

function classify(p: Puzzle): PieceKind[] {
  const inGrip = new Uint8Array(p.pieces.length);
  const tipGrip = new Uint8Array(p.pieces.length);
  for (const g of p.grips) {
    for (const pc of g.pieces) inGrip[pc] = 1;
    if (p.def.family === 'pyraminx' && g.pieces.length === 1) for (const pc of g.pieces) tipGrip[pc] = 1;
  }
  return p.pieces.map((pc, i) => {
    if (!inGrip[i]) return 'fixed';
    if (tipGrip[i]) return 'tip';
    const k = pc.stickers.length;
    if (k === 1) return 'center';
    if (k >= 3) return p.def.family === 'pyraminx' ? 'center' : 'corner';
    if (p.def.family === 'cube' && p.def.dims![0] > 3) {
      // A midge sits on the middle of its edge: one coordinate is 0.
      return pc.center.some((c) => Math.abs(c) < 1e-6) ? 'edge' : 'wing';
    }
    return 'edge';
  });
}

/** BFS distances between positions under all moves (symmetric since moves invert). */
function distances(n: number, perms: Int32Array[]): Uint8Array {
  const d = new Uint8Array(n * n).fill(255);
  const queue = new Int32Array(n);
  for (let src = 0; src < n; src++) {
    const row = src * n;
    d[row + src] = 0;
    queue[0] = src;
    let head = 0;
    let tail = 1;
    while (head < tail) {
      const x = queue[head++];
      const nd = d[row + x] + 1;
      for (const perm of perms) {
        const y = perm[x];
        if (d[row + y] === 255) {
          d[row + y] = nd;
          queue[tail++] = y;
        }
      }
    }
  }
  return d;
}

function compose(a: Int32Array, b: Int32Array): Int32Array {
  // First a, then b.
  const out = new Int32Array(a.length);
  for (let i = 0; i < a.length; i++) out[i] = b[a[i]];
  return out;
}

/**
 * Whole-puzzle rotations reachable by moves. On cubes and cuboids turning every layer of
 * an axis rotates the puzzle; other families have a piece that never leaves its place
 * (fixed centers, the Skewb's fixed corner, Pyraminx axial pieces), so only the identity.
 */
function findRotations(p: Puzzle): Int32Array[] {
  const n = p.stickers.length;
  const id = new Int32Array(n).map((_, i) => i);
  if (!p.def.dims) return [id];
  const gens: Int32Array[] = [];
  for (const axis of [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
  ]) {
    let perm: Int32Array | null = null;
    for (const g of p.grips) {
      const d = g.normal[0] * axis[0] + g.normal[1] * axis[1] + g.normal[2] * axis[2];
      if (Math.abs(d) < 0.5) continue;
      const amt = g.order === 2 ? 1 : d > 0 ? 1 : g.order - 1;
      const gp = gripPerm(p, g.index, amt);
      perm = perm ? compose(perm, gp) : gp;
    }
    if (perm) gens.push(perm);
  }
  const key = (x: Int32Array) => x.join(',');
  const seen = new Map<string, Int32Array>([[key(id), id as Int32Array]]);
  const queue: Int32Array[] = [id];
  while (queue.length) {
    const cur = queue.shift()!;
    for (const g of gens) {
      const nx = compose(cur, g);
      const k = key(nx);
      if (!seen.has(k)) {
        seen.set(k, nx);
        queue.push(nx);
      }
    }
  }
  return [...seen.values()];
}

/** Target of a solve: which color every position should show, and which sticker belongs where. */
export interface Target {
  /** Color each position must show. */
  color: Uint8Array;
  /** The sticker that belongs at each position (any twin of it is fine too). */
  sticker: Int32Array;
  /** Rotation used (destination perm): sticker i belongs at rot[i]. */
  rot: Int32Array;
}

export function makeTarget(p: Puzzle, rot: Int32Array): Target {
  const n = p.stickers.length;
  const color = new Uint8Array(n);
  const sticker = new Int32Array(n);
  for (let i = 0; i < n; i++) {
    color[rot[i]] = p.stickers[i].color;
    sticker[rot[i]] = i;
  }
  return { color, sticker, rot };
}

/** Pick the rotation that already matches the most, strongly preferring distinct centers. */
export function chooseTarget(an: Analysis, s: State): Target {
  const p = an.p;
  let best: Target | null = null;
  let bestScore = -1;
  for (const rot of an.rotations) {
    const t = makeTarget(p, rot);
    let score = 0;
    for (let i = 0; i < an.n; i++) {
      if (p.stickers[s[i]].color !== t.color[i]) continue;
      const pc = p.pieces[p.stickers[i].piece];
      score += pc.stickers.length === 1 && an.locked.includes(an.pieceOrbit[pc.id]) ? 1000 : 1;
    }
    if (score > bestScore) {
      bestScore = score;
      best = t;
    }
  }
  return best!;
}

/** Bitmask of locked orbits whose piece permutation (current → target) is odd. */
export function stateParity(an: Analysis, s: State, t: Target): number {
  const p = an.p;
  const np = p.pieces.length;
  // sigma[slot] = slot where the piece now in `slot` belongs.
  const sigma = new Int32Array(np).map((_, i) => i);
  for (const pc of p.pieces) {
    const x = pc.stickers[0];
    sigma[pc.id] = p.stickers[t.rot[s[x]]].piece;
  }
  let mask = 0;
  an.locked.forEach((oid, k) => {
    if (permParity(sigma, an.orbits[oid])) mask |= 1 << k;
  });
  return mask;
}
