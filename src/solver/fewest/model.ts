/**
 * Piece-level view of a puzzle, derived from the engine's sticker model.
 *
 * Every piece "slot" (the home place of piece id P) gets its sticker positions in a cyclic
 * order around the piece, starting at a reference sticker. A piece sitting in slot P with
 * orientation o has its own reference sticker at slots[P][o]. Moves map slots to slots
 * with a fixed twist, which is what coordinates and move tables are built from.
 */
import {
  type Move,
  type Puzzle,
  type State,
  type Vec3,
  cross,
  dist,
  dot,
  gripPerm,
  normalize,
  rotate,
  sub,
} from '../../engine';

export interface PieceModel {
  puzzle: Puzzle;
  /** Ordered sticker positions of each slot (piece id). */
  slots: number[][];
  /** For each sticker position: slot * 8 + index inside the slot. */
  stickerSlot: Int32Array;
  /** Connected components of slots under all grips. */
  orbits: number[][];
}

const modelCache = new WeakMap<Puzzle, Map<string, PieceModel>>();

/**
 * Build the piece model. `refPriority(stickerPos)` picks each slot's reference sticker
 * (lowest wins; ties keep the first in cyclic order). Default: lowest face index.
 */
export function pieceModel(
  p: Puzzle,
  refPriority: (sticker: number) => number = (s) => p.stickers[s].face,
  cacheKey = 'face',
): PieceModel {
  let byKey = modelCache.get(p);
  if (!byKey) modelCache.set(p, (byKey = new Map()));
  const hit = byKey.get(cacheKey);
  if (hit) return hit;

  const slots = p.pieces.map((piece) => {
    const st = piece.stickers.slice();
    if (st.length <= 2) {
      st.sort((a, b) => refPriority(a) - refPriority(b));
      return st;
    }
    const axis = normalize(piece.center);
    const ref = Math.abs(axis[0]) < 0.9 ? ([1, 0, 0] as Vec3) : ([0, 1, 0] as Vec3);
    const u = normalize(cross(axis, ref));
    const v = cross(axis, u);
    const ang = (s: number) => {
      const d = sub(p.stickers[s].center, piece.center);
      return Math.atan2(dot(d, v), dot(d, u));
    };
    st.sort((a, b) => ang(a) - ang(b));
    let best = 0;
    for (let i = 1; i < st.length; i++) if (refPriority(st[i]) < refPriority(st[best])) best = i;
    return [...st.slice(best), ...st.slice(0, best)];
  });
  const stickerSlot = new Int32Array(p.stickers.length);
  slots.forEach((st, P) => st.forEach((s, i) => (stickerSlot[s] = P * 8 + i)));

  // Orbits: union-find over slot images under every grip.
  const parent = slots.map((_, i) => i);
  const find = (x: number): number => (parent[x] === x ? x : (parent[x] = find(parent[x])));
  for (const g of p.grips) {
    for (const P of g.pieces) {
      const Q = stickerSlot[g.perm[slots[P][0]]] >> 3;
      parent[find(P)] = find(Q);
    }
  }
  const groups = new Map<number, number[]>();
  slots.forEach((_, i) => {
    const r = find(i);
    if (!groups.has(r)) groups.set(r, []);
    groups.get(r)!.push(i);
  });
  const model: PieceModel = { puzzle: p, slots, stickerSlot, orbits: [...groups.values()] };
  byKey.set(cacheKey, model);
  return model;
}

/** A set of slots closed under the moves in use, with local indices 0..n-1. */
export interface Orbit {
  slots: number[];
  /** Stickers per piece (orientations). */
  k: number;
  /** Per move (index into the move list): destination local index and twist of each local slot. */
  dest: Int32Array[];
  twist: Int32Array[];
}

/** Piece-level effect of `moves` on the given slots (must be closed under those moves). */
export function makeOrbit(model: PieceModel, slotIds: number[], moves: Move[]): Orbit {
  const p = model.puzzle;
  const k = model.slots[slotIds[0]].length;
  const local = new Map<number, number>();
  slotIds.forEach((s, i) => local.set(s, i));
  const dest: Int32Array[] = [];
  const twist: Int32Array[] = [];
  for (const m of moves) {
    const perm = gripPerm(p, m.grip, m.amount);
    const d = new Int32Array(slotIds.length);
    const t = new Int32Array(slotIds.length);
    slotIds.forEach((P, i) => {
      const ss = model.stickerSlot[perm[model.slots[P][0]]];
      const Q = local.get(ss >> 3);
      if (Q === undefined) throw new Error(`orbit not closed under move ${m.grip}/${m.amount}`);
      d[i] = Q;
      t[i] = ss & 7;
    });
    dest.push(d);
    twist.push(t);
  }
  return { slots: slotIds, k, dest, twist };
}

/** Pieces of one orbit in a state: perm[i] = local index of the piece in local slot i, ori[i]. */
export interface Arrangement {
  perm: Int32Array;
  ori: Int32Array;
}

/** Read an orbit's arrangement from a sticker state. Throws if a piece from outside sits there. */
export function readOrbit(model: PieceModel, orbit: Orbit, s: State): Arrangement {
  const local = new Map<number, number>();
  orbit.slots.forEach((P, i) => local.set(P, i));
  const n = orbit.slots.length;
  const perm = new Int32Array(n);
  const ori = new Int32Array(n);
  orbit.slots.forEach((P, i) => {
    const ss = model.stickerSlot[s[model.slots[P][0]]];
    const X = local.get(ss >> 3);
    if (X === undefined) throw new Error('piece outside its orbit');
    perm[i] = X;
    ori[i] = (orbit.k - (ss & 7)) % orbit.k;
  });
  return { perm, ori };
}

export function applyOrbitMove(o: Orbit, a: Arrangement, mi: number, out?: Arrangement): Arrangement {
  const n = a.perm.length;
  const res = out ?? { perm: new Int32Array(n), ori: new Int32Array(n) };
  const d = o.dest[mi];
  const t = o.twist[mi];
  for (let i = 0; i < n; i++) {
    res.perm[d[i]] = a.perm[i];
    res.ori[d[i]] = (a.ori[i] + t[i]) % o.k;
  }
  return res;
}

// ---- whole-puzzle rotations ---------------------------------------------------------

export interface Rotation {
  /** perm[i] = position that sticker position i moves to. */
  perm: Int32Array;
  /** For original move (grip, amount): the move in the rotated frame is mapped back by moveBack. */
  moveBack: (m: Move) => Move;
}

const rotCache = new WeakMap<Puzzle, Rotation[]>();

/**
 * All rotations of the whole puzzle that map it onto itself (identity first), generated
 * from turns about grip axes. Rotating a state (as if it were a move) keeps isSolved.
 */
export function puzzleRotations(p: Puzzle): Rotation[] {
  const hit = rotCache.get(p);
  if (hit) return hit;
  const n = p.stickers.length;
  const tryRot = (axis: Vec3, angle: number): Int32Array | null => {
    const perm = new Int32Array(n);
    for (const s of p.stickers) {
      const c = rotate(s.center, axis, angle);
      const nn = rotate(s.normal, axis, angle);
      const t = p.stickers.find((x) => dist(x.center, c) < 1e-4 && dot(x.normal, nn) > 0.999);
      if (!t) return null;
      perm[s.id] = t.id;
    }
    return perm;
  };
  const gens: Int32Array[] = [];
  const axes: Vec3[] = [];
  for (const g of p.grips) if (!axes.some((a) => Math.abs(dot(a, g.normal)) > 1 - 1e-6)) axes.push(g.normal);
  for (const a of axes) {
    for (const k of [5, 4, 3, 2]) {
      const r = tryRot(a, (2 * Math.PI) / k);
      if (r) {
        gens.push(r);
        break;
      }
    }
  }
  const key = (q: Int32Array) => q.join(',');
  const id = new Int32Array(n).map((_, i) => i);
  const perms: Int32Array[] = [id];
  const seen = new Set([key(id)]);
  for (let i = 0; i < perms.length; i++) {
    for (const g of gens) {
      const c = new Int32Array(n);
      for (let j = 0; j < n; j++) c[j] = g[perms[i][j]];
      const kc = key(c);
      if (!seen.has(kc)) {
        seen.add(kc);
        perms.push(c);
      }
    }
  }
  // Grip lookup by sorted sticker set.
  const bySet = new Map<string, number>();
  p.grips.forEach((g) => bySet.set([...g.stickers].sort((a, b) => a - b).join(','), g.index));
  const rots: Rotation[] = perms.map((r) => {
    const inv = new Int32Array(n);
    for (let i = 0; i < n; i++) inv[r[i]] = i;
    const memo = new Map<number, Move>();
    return {
      perm: r,
      moveBack: (m: Move) => {
        const mk = m.grip * 64 + m.amount;
        const got = memo.get(mk);
        if (got) return got;
        // Move q in the rotated frame equals r^-1 q r on the original state.
        const q = gripPerm(p, m.grip, m.amount);
        const set = p.grips[m.grip].stickers.map((x) => inv[x]).sort((a, b) => a - b);
        const g = bySet.get(set.join(','));
        if (g === undefined) throw new Error('rotation does not map grips to grips');
        const p1 = gripPerm(p, g, 1);
        const probe = p.grips[g].stickers.find((x) => p1[x] !== x)!;
        const want = inv[q[r[probe]]];
        for (let a = 1; a < p.grips[g].order; a++) {
          if (gripPerm(p, g, a)[probe] === want) {
            const res = { grip: g, amount: a };
            memo.set(mk, res);
            return res;
          }
        }
        throw new Error('rotation move mapping failed');
      },
    };
  });
  rotCache.set(p, rots);
  return rots;
}

/** Rotate a state as a whole: sticker at position i moves to rot.perm[i]. */
export function rotateState(s: State, rot: Rotation): State {
  const out = new Uint16Array(s.length);
  for (let i = 0; i < s.length; i++) out[rot.perm[i]] = s[i];
  return out;
}
