import { buildPuzzle } from '../build';
import { type Vec3, add, centroid, dot, lerp, scale, sub } from '../geom';
import type { Grip, Piece, Puzzle, PuzzleDef, Sticker } from '../types';

/**
 * Even-layer Megaminx (Kilominx, Master Kilominx...). No flat cuts give these, so take the
 * plane-cut layout with one more layer, keep only the corner grids (which every turn maps to
 * corner grids) and stretch each grid over its fifth of the face.
 */
export function buildEvenMegaminx(def: PuzzleDef): Puzzle {
  const base = buildPuzzle(def);
  const size = def.size!;
  const m = size / 2;
  const frac = 1 / (size + 1); // width of one base cell, as a fraction of an edge

  const newId = new Int32Array(base.stickers.length).fill(-1);
  const stickers: Sticker[] = [];
  for (const s of base.stickers) {
    const poly = warp(def.faces[s.face].polygon, s.center, m, frac);
    if (!poly) continue;
    newId[s.id] = stickers.length;
    stickers.push({ ...s, id: stickers.length, polygon: poly, center: centroid(poly) });
  }

  const pieces: Piece[] = [];
  const newPiece = new Int32Array(base.pieces.length).fill(-1);
  for (const p of base.pieces) {
    const kept = p.stickers.map((i) => newId[i]).filter((i) => i >= 0);
    if (!kept.length) continue;
    const id = pieces.length;
    newPiece[p.id] = id;
    for (const i of kept) stickers[i].piece = id;
    pieces.push({
      id,
      stickers: kept,
      center: centroid(kept.map((i) => stickers[i].center)),
      signature: p.signature,
      solid: kept.flatMap((i) => frustum(stickers[i].polygon, 0.72)),
    });
  }

  const grips: Grip[] = base.grips.map((g) => {
    const perm = new Int32Array(stickers.length);
    for (let i = 0; i < base.stickers.length; i++) if (newId[i] >= 0) perm[newId[i]] = newId[g.perm[i]];
    const moved = g.stickers.map((i) => newId[i]).filter((i) => i >= 0);
    const src = Int32Array.from(moved);
    return {
      ...g,
      stickers: moved,
      pieces: g.pieces.map((i) => newPiece[i]).filter((i) => i >= 0),
      perm,
      src,
      dst: src.map((i) => perm[i]),
    };
  });

  const faceStickers: number[][] = def.faces.map(() => []);
  for (const s of stickers) faceStickers[s.face].push(s.id);
  return { def, stickers, pieces, grips, gripByName: base.gripByName, faceStickers, cuts: base.cuts };
}

/** The new outline of the base sticker centred at c, or null if it is not in a corner grid. */
function warp(face: Vec3[], c: Vec3, m: number, frac: number): Vec3[] | null {
  const mid = centroid(face);
  for (let v = 0; v < 5; v++) {
    const o = face[v];
    const a = sub(face[(v + 1) % 5], o);
    const b = sub(face[(v + 4) % 5], o);
    // c = o + alpha*a + beta*b
    const d = sub(c, o);
    const aa = dot(a, a);
    const ab = dot(a, b);
    const bb = dot(b, b);
    const det = aa * bb - ab * ab;
    const alpha = (dot(d, a) * bb - dot(d, b) * ab) / det;
    const beta = (dot(d, b) * aa - dot(d, a) * ab) / det;
    if (alpha > m * frac || beta > m * frac) continue;
    const i = Math.floor(alpha / frac);
    const j = Math.floor(beta / frac);
    const pa = add(o, scale(a, 0.5));
    const pb = add(o, scale(b, 0.5));
    const at = (u: number, w: number) => lerp(lerp(o, pa, u), lerp(pb, mid, u), w);
    return [at(i / m, j / m), at((i + 1) / m, j / m), at((i + 1) / m, (j + 1) / m), at(i / m, (j + 1) / m)];
  }
  return null;
}

/** A body under one sticker: the sticker, a smaller copy toward the centre, and the sides. */
function frustum(top: Vec3[], k: number): Vec3[][] {
  const low = top.map((p) => scale(p, k));
  const sides = top.map((p, i) => {
    const j = (i + 1) % top.length;
    return [p, low[i], low[j], top[j]];
  });
  return [top, [...low].reverse(), ...sides];
}
