// Pure 3-cycle library for the big-cube solver, worked out once on a 9×9×9 reference cube.
//
// Every center orbit of an N×N×N (24 stickers: generic "obliques", diagonal "x-centers",
// odd-N "t-centers") and every wing orbit behaves the same whatever N is: a move only cares
// whether a sticker's coordinate equals its layer. So 3-cycles found on the reference cube with
// layers named by role (a, b, N-1-a, ...) carry over to any N by renaming the layers.
//
// Base commutators:
//   centers  [r u r', Y]   r, u inner slices, Y the face turn on u's axis (meets r u r' in one sticker)
//   wings    [x, A B A']   x an inner slice, A, B face turns (meets x in one wing)
// then conjugates by single moves until every 3-cycle of the orbit is covered.
import { Grid } from './grid';

export type OrbitKind = 'generic' | 'diag' | 'tee' | 'wing';
export const REF = 9;
const M = REF - 1;

/** Inner layers each kind uses, on the reference cube (mid = 4). */
const ROLES: Record<OrbitKind, number[]> = {
  generic: [1, 2, 6, 7],
  diag: [1, 7],
  tee: [1, 4, 7],
  wing: [1, 7],
};
const SEED: Record<OrbitKind, [number, number, number]> = {
  generic: [M, 1, 2],
  diag: [M, 1, 1],
  tee: [M, 1, 4],
  wing: [M, M, 1],
};

/** A move on the reference cube: (axis, layer, q) packed. */
export const pack = (axis: number, layer: number, q: number) => (axis * REF + layer) * 4 + (((q % 4) + 4) % 4);
export const unpack = (code: number) => ({ axis: Math.floor(code / 4 / REF), layer: Math.floor(code / 4) % REF, q: code % 4 });
const inv = (code: number) => code - (code % 4) + ((4 - (code % 4)) % 4);

export interface Entry {
  /** Pairs [from, to] of orbit labels: the sticker at `from` ends at `to`. */
  map: [number, number][];
  /** Reference-cube moves. */
  seq: number[];
}

export interface Library {
  kind: OrbitKind;
  /** Reference-cube sticker index of each label. */
  labels: number[];
  /** Wings: partner label (the other sticker of the same wing). */
  partner: number[];
  /** Entries by from·L + to, shortest first. */
  byPair: Map<number, Entry[]>;
  /** Centers: pairList[q·L + p] = entries moving q to p, and pairThird[...] the r each sends p to. */
  pairList: Entry[][];
  pairThird: Int32Array[];
  /** Sticker orbit of each label (wings have two: 0 holds the seed). A wing is named by its class-0 label. */
  cls: number[];
  /** Number of distinct cycles found (for tests). */
  count: number;
}

const grid = new Grid(REF);
const permCache = new Map<number, Int32Array>();
function perm(code: number): Int32Array {
  let p = permCache.get(code);
  if (!p) {
    const { axis, layer, q } = unpack(code);
    p = new Int32Array(grid.size);
    for (let i = 0; i < grid.size; i++) p[i] = grid.turn(i, axis, layer, q);
    permCache.set(code, p);
  }
  return p;
}
const seqBuf = new Int32Array(grid.size);
/** Permutation of a move sequence (a shared buffer: read it before the next call). */
function seqPerm(seq: number[]): Int32Array {
  const cur = seqBuf;
  for (let i = 0; i < cur.length; i++) cur[i] = i;
  for (const c of seq) {
    const p = perm(c);
    for (let i = 0; i < cur.length; i++) cur[i] = p[cur[i]];
  }
  return cur;
}

const cache = new Map<OrbitKind, Library>();

export function library(kind: OrbitKind): Library {
  let lib = cache.get(kind);
  if (!lib) {
    lib = build(kind);
    cache.set(kind, lib);
  }
  return lib;
}

function build(kind: OrbitKind): Library {
  const roles = ROLES[kind];
  const layers = [0, M, ...roles];
  const moves: number[] = [];
  for (let a = 0; a < 3; a++) for (const L of layers) for (let q = 1; q < 4; q++) moves.push(pack(a, L, q));

  // Orbit of the seed under all moves.
  const seed = grid.index(0, 1, SEED[kind]);
  const labelOf = new Map<number, number>([[seed, 0]]);
  const labels = [seed];
  if (kind === 'wing') {
    // A wing's two stickers lie in two different sticker orbits; take both.
    const other = grid.index(1, 1, SEED[kind]);
    labelOf.set(other, 1);
    labels.push(other);
  }
  for (let i = 0; i < labels.length; i++) {
    for (const mv of moves) {
      const t = perm(mv)[labels[i]];
      if (!labelOf.has(t)) {
        labelOf.set(t, labels.length);
        labels.push(t);
      }
    }
  }
  const L = labels.length;
  const partner = labels.map((r) => {
    const c = grid.decode(r).c;
    const other = labels.findIndex((o, k) => o !== r && grid.decode(o).c.every((v, i) => v === c[i]));
    return other;
  });

  const labelAt = new Int32Array(grid.size).fill(-1);
  labels.forEach((r, l) => (labelAt[r] = l));

  // Base commutators.
  const base: number[][] = [];
  const qs = kind === 'wing' ? [1, 2, 3] : [1, 3];
  if (kind !== 'wing') {
    for (let au = 0; au < 3; au++)
      for (const F of [0, M])
        for (let q3 = 1; q3 < 4; q3++)
          for (let ar = 0; ar < 3; ar++) {
            if (ar === au) continue;
            for (const r of roles)
              for (const q1 of qs)
                for (const u of roles)
                  for (const q2 of qs) {
                    const R = pack(ar, r, q1);
                    const U = pack(au, u, q2);
                    const Y = pack(au, F, q3);
                    base.push([R, U, inv(R), Y, R, inv(U), inv(R), inv(Y)]);
                  }
          }
  } else {
    for (let ax = 0; ax < 3; ax++)
      for (const r of roles)
        for (const qx of qs)
          for (let aa = 0; aa < 3; aa++)
            for (const La of [0, M])
              for (let qa = 1; qa < 4; qa++)
                for (let ab = 0; ab < 3; ab++) {
                  if (ab === aa) continue;
                  for (const Lb of [0, M])
                    for (let qb = 1; qb < 4; qb++) {
                      const X = pack(ax, r, qx);
                      const A = pack(aa, La, qa);
                      const B = pack(ab, Lb, qb);
                      base.push([X, A, B, inv(A), inv(X), A, inv(B), inv(A)]);
                    }
                }
  }

  const want = kind === 'wing' ? 6 : 3;
  // Labels of the seed's own sticker orbit: a cycle is named by its moves on those (a wing
  // cycle's other three pairs follow from them), packed into one number.
  const inSeedOrbit = new Uint8Array(L);
  inSeedOrbit[0] = 1;
  for (const todo = [0]; todo.length; ) {
    const l = todo.pop()!;
    for (const mv of moves) {
      const t = labelOf.get(perm(mv)[labels[l]])!;
      if (!inSeedOrbit[t]) {
        inSeedOrbit[t] = 1;
        todo.push(t);
      }
    }
  }
  // A 3-cycle p → q → r on the seed orbit, written from its smallest label, is one index.
  const orank = new Int32Array(L).fill(-1);
  let O = 0;
  for (let l = 0; l < L; l++) if (inSeedOrbit[l]) orank[l] = O++;
  const img = new Int32Array(O).fill(-1);
  const src = [0, 0, 0];
  const keyOfPairs = (n: number, from: (j: number) => number, to: (j: number) => number) => {
    let c = 0;
    for (let j = 0; j < n; j++) {
      const a = from(j);
      if (!inSeedOrbit[a]) continue;
      img[orank[a]] = orank[to(j)];
      src[c++] = orank[a];
    }
    const p = Math.min(src[0], src[1], src[2]);
    const q = img[p];
    return (p * O + q) * O + img[q];
  };
  const keyOf = (map: [number, number][]) =>
    keyOfPairs(
      map.length,
      (j) => map[j][0],
      (j) => map[j][1],
    );
  const seen = new Map<number, Entry>();
  const seenAt = new Uint8Array(O * O * O);
  let frontier: Entry[] = [];
  for (const seq of base) {
    const p = seqPerm(seq);
    const map: [number, number][] = [];
    let pure = true;
    for (let i = 0; i < p.length && pure; i++) {
      if (p[i] === i) continue;
      const a = labelAt[i];
      const b = labelAt[p[i]];
      if (a < 0 || b < 0) pure = false;
      else map.push([a, b]);
    }
    if (!pure || map.length !== want) continue;
    const k = keyOf(map);
    if (!seenAt[k]) {
      const e = { map, seq };
      seen.set(k, e);
      seenAt[k] = 1;
      frontier.push(e);
    }
  }

  // Conjugate by single moves: S E S' sends S⁻¹(x) to S⁻¹(y) for each x → y of E.
  const labelPerm = moves.map((mv) => {
    const p = perm(inv(mv));
    return labels.map((r) => labelOf.get(p[r])!);
  });
  const target = kind === 'wing' ? (24 * 23 * 22) / 3 : (L * (L - 1) * (L - 2)) / 3;
  for (let depth = 0; depth < 4 && seen.size < target && frontier.length; depth++) {
    const next: Entry[] = [];
    for (const e of frontier) {
      const n = e.map.length;
      for (let mi = 0; mi < moves.length; mi++) {
        const lp = labelPerm[mi];
        const em = e.map;
        const k = keyOfPairs(
          n,
          (j) => lp[em[j][0]],
          (j) => lp[em[j][1]],
        );
        if (seenAt[k]) continue;
        const mv = moves[mi];
        const map = e.map.map(([a, b]) => [lp[a], lp[b]] as [number, number]);
        const ne = { map, seq: [mv, ...e.seq, inv(mv)] };
        seen.set(k, ne);
        seenAt[k] = 1;
        next.push(ne);
      }
      if (seen.size >= target) break;
    }
    frontier = next;
  }

  const byPair = new Map<number, Entry[]>();
  for (const e of seen.values()) {
    for (const [a, b] of e.map) {
      const k = a * L + b;
      let list = byPair.get(k);
      if (!list) byPair.set(k, (list = []));
      list.push(e);
    }
  }
  for (const list of byPair.values()) list.sort((x, y) => x.seq.length - y.seq.length);
  const cls = labels.map((_, l) => (l === 0 || byPair.has(l) ? 0 : 1));
  const pairList: Entry[][] = [];
  const pairThird: Int32Array[] = [];
  for (let k = 0; k < L * L; k++) {
    const list = byPair.get(k) ?? [];
    const to = k % L;
    pairList.push(list);
    pairThird.push(Int32Array.from(list, (e) => e.map.find(([a]) => a === to)?.[1] ?? -1));
  }
  return { kind, labels, partner, byPair, pairList, pairThird, cls, count: seen.size };
}

/** Reference coordinates of each label (for mapping onto a real cube). */
export function labelCoords(lib: Library): { axis: number; sign: number; c: [number, number, number] }[] {
  return lib.labels.map((r) => grid.decode(r));
}
