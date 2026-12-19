// Fast builder for big cubes and cuboids (any side above 10, up to 100).
// The generic builder clips polygons and matches stickers pairwise, which is fine for small
// puzzles but far too slow for a 100×100×100 (60,000 stickers, 300 grips). This one lays the
// stickers out on a grid, finds grip images through a hash of integer coordinates, and keeps
// the full-length permutations and piece signatures lazy so memory stays small.
import { type Vec3, dot, rotate } from './geom';
import { collectCuts } from './build';
import type { Grip, Piece, Puzzle, PuzzleDef, Sticker } from './types';

/** Integer key for a point whose doubled coordinates are integers (sticker and piece centers). */
function key(x: number, y: number, z: number, n: number): number {
  // Doubled coordinates lie in [-2n, 2n]; shift to non-negative and pack.
  const s = 4 * n + 1;
  return (Math.round(2 * x) + 2 * n) + s * ((Math.round(2 * y) + 2 * n) + s * (Math.round(2 * z) + 2 * n));
}

export function buildCuboidFast(def: PuzzleDef): Puzzle {
  const [X, Y, Z] = def.dims!;
  const n = Math.max(X, Y, Z);
  const cuts = collectCuts(def);

  // 1. Stickers: a grid on each face, in face order, wound like the face polygon.
  const stickers: Sticker[] = [];
  def.faces.forEach((face, fi) => {
    const poly = face.polygon;
    // Face normal from the polygon (outward).
    const e1 = [poly[1][0] - poly[0][0], poly[1][1] - poly[0][1], poly[1][2] - poly[0][2]];
    const e2 = [poly[2][0] - poly[1][0], poly[2][1] - poly[1][1], poly[2][2] - poly[1][2]];
    const normal: Vec3 = [
      Math.sign(e1[1] * e2[2] - e1[2] * e2[1]),
      Math.sign(e1[2] * e2[0] - e1[0] * e2[2]),
      Math.sign(e1[0] * e2[1] - e1[1] * e2[0]),
    ].map((v) => v || 0) as Vec3;
    const len1 = Math.round(Math.hypot(...e1));
    const len2 = Math.round(Math.hypot(...e2));
    const u = e1.map((v) => v / len1) as Vec3;
    const w = e2.map((v) => v / len2) as Vec3;
    const o = poly[0];
    for (let j = 0; j < len2; j++) {
      for (let i = 0; i < len1; i++) {
        const at = (a: number, b: number): Vec3 => [
          o[0] + u[0] * a + w[0] * b,
          o[1] + u[1] * a + w[1] * b,
          o[2] + u[2] * a + w[2] * b,
        ];
        const polygon = [at(i, j), at(i + 1, j), at(i + 1, j + 1), at(i, j + 1)];
        stickers.push({
          id: stickers.length,
          face: fi,
          color: face.color,
          polygon,
          center: at(i + 0.5, j + 0.5),
          normal,
          piece: -1,
        });
      }
    }
  });

  // 2. Pieces: one per cubie, found from the sticker center half a unit inward.
  const pieces: Piece[] = [];
  const pieceByKey = new Map<number, number>();
  for (const s of stickers) {
    const c = s.center;
    const k = key(c[0] - s.normal[0] / 2, c[1] - s.normal[1] / 2, c[2] - s.normal[2] / 2, n);
    let pid = pieceByKey.get(k);
    if (pid === undefined) {
      pid = pieces.length;
      pieceByKey.set(k, pid);
      pieces.push(lazyPiece(pid, stickers, cuts));
    }
    pieces[pid].stickers.push(s.id);
    s.piece = pid;
  }
  for (const p of pieces) {
    const c: Vec3 = [0, 0, 0];
    for (const sid of p.stickers) for (let a = 0; a < 3; a++) c[a] += stickers[sid].center[a];
    p.center = c.map((v) => v / p.stickers.length) as Vec3;
  }

  // Sticker lookup by (center, normal): normals are axis vectors, so fold them into the key.
  const byKey = new Map<number, number>();
  const nk = (nv: Vec3) => (Math.round(nv[0]) + 1) + 3 * (Math.round(nv[1]) + 1) + 9 * (Math.round(nv[2]) + 1);
  const stride = (4 * n + 1) ** 3;
  for (const s of stickers) byKey.set(key(s.center[0], s.center[1], s.center[2], n) + stride * nk(s.normal), s.id);

  // 3. Grips: selection by the grip's interval, image by rotating and looking up.
  const total = stickers.length;
  const grips: Grip[] = def.grips.map((g, index) => {
    const src: number[] = [];
    for (const s of stickers) {
      const d = dot(g.normal, s.center);
      if (d > g.lo + 1e-6 && d < g.hi - 1e-6) src.push(s.id);
    }
    if (src.length === 0) throw new Error(`${def.id}: grip ${g.name} selects no stickers`);
    const angle = (-2 * Math.PI) / g.order;
    const dst = new Int32Array(src.length);
    src.forEach((sid, k) => {
      const s = stickers[sid];
      const rc = rotate(s.center, g.normal, angle);
      const rn = rotate(s.normal, g.normal, angle);
      const t = byKey.get(key(rc[0], rc[1], rc[2], n) + stride * nk(rn));
      if (t === undefined) throw new Error(`${def.id}: grip ${g.name} does not map sticker ${sid} onto the puzzle`);
      dst[k] = t;
    });
    const pieceSet = [...new Set(src.map((sid) => stickers[sid].piece))].sort((a, b) => a - b);
    return lazyGrip({ ...g, index, stickers: src, pieces: pieceSet, src: Int32Array.from(src), dst }, total);
  });

  const gripByName = new Map<string, number>();
  grips.forEach((g) => gripByName.set(g.name, g.index));
  const faceStickers: number[][] = def.faces.map(() => []);
  for (const s of stickers) faceStickers[s.face].push(s.id);
  return { def, stickers, pieces, grips, gripByName, faceStickers, cuts };
}

/** A piece whose cut-plane signature is only computed when something asks for it. */
function lazyPiece(id: number, stickers: Sticker[], cuts: { normal: Vec3; offset: number }[]): Piece {
  let sig: Int8Array | null = null;
  const p = { id, stickers: [] as number[], center: [0, 0, 0] as Vec3 } as Piece;
  Object.defineProperty(p, 'signature', {
    enumerable: true,
    get() {
      if (!sig) {
        const c = stickers[p.stickers[0]].center;
        sig = new Int8Array(cuts.length);
        cuts.forEach((cut, i) => (sig![i] = dot(cut.normal, c) - cut.offset > 0 ? 1 : -1));
      }
      return sig;
    },
  });
  return p;
}

/** A grip whose full-length `perm` is built on first use from its sparse src/dst. */
function lazyGrip(g: Omit<Grip, 'perm'>, total: number): Grip {
  let perm: Int32Array | null = null;
  const out = g as Grip;
  Object.defineProperty(out, 'perm', {
    enumerable: true,
    get() {
      if (!perm) {
        perm = new Int32Array(total);
        for (let i = 0; i < total; i++) perm[i] = i;
        for (let k = 0; k < g.src.length; k++) perm[g.src[k]] = g.dst[k];
      }
      return perm;
    },
  });
  return out;
}
