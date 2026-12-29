import {
  type Vec3,
  EPS,
  centroid,
  clipPolyhedron,
  dot,
  dist,
  polygonArea,
  polygonNormal,
  rotate,
  signedDistance,
  splitPolygon,
} from './geom';
import type { Grip, Piece, Puzzle, PuzzleDef, Sticker } from './types';

/** Turn a puzzle definition into stickers, pieces and grip permutations. */
export function buildPuzzle(def: PuzzleDef): Puzzle {
  const cuts = collectCuts(def);

  // 1. Stickers: clip every face by every cut plane.
  const stickers: Sticker[] = [];
  def.faces.forEach((face, fi) => {
    let polys: Vec3[][] = [face.polygon];
    for (const c of cuts) {
      const next: Vec3[][] = [];
      for (const p of polys) {
        const { pos, neg } = splitPolygon(p, c);
        if (pos.length >= 3 && polygonArea(pos) > 1e-5) next.push(pos);
        if (neg.length >= 3 && polygonArea(neg) > 1e-5) next.push(neg);
      }
      polys = next;
    }
    const normal = polygonNormal(face.polygon);
    for (const poly of polys) {
      stickers.push({
        id: stickers.length,
        face: fi,
        color: face.color,
        polygon: poly,
        center: centroid(poly),
        normal,
        piece: -1,
      });
    }
  });

  // 2. Pieces: stickers sharing the same side of every cut plane.
  const pieces: Piece[] = [];
  const bySig = new Map<string, number>();
  for (const s of stickers) {
    const sig = new Int8Array(cuts.length);
    cuts.forEach((c, i) => (sig[i] = signedDistance(c, s.center) > 0 ? 1 : -1));
    const key = sig.join(',');
    let pid = bySig.get(key);
    if (pid === undefined) {
      pid = pieces.length;
      bySig.set(key, pid);
      pieces.push({ id: pid, stickers: [], center: [0, 0, 0], signature: sig });
    }
    pieces[pid].stickers.push(s.id);
    s.piece = pid;
  }
  for (const p of pieces) p.center = centroid(p.stickers.map((i) => stickers[i].center));

  // 3. Grips: selected stickers and their permutation.
  const grips: Grip[] = def.grips.map((g, index) => {
    const sel = stickers.filter((s) => {
      const d = dot(g.normal, s.center);
      return d > g.lo + EPS && d < g.hi - EPS;
    });
    if (sel.length === 0) throw new Error(`${def.id}: grip ${g.name} selects no stickers`);
    if (sel.length === stickers.length) throw new Error(`${def.id}: grip ${g.name} selects the whole puzzle`);
    const angle = (-2 * Math.PI) / g.order;
    const perm = new Int32Array(stickers.length);
    for (let i = 0; i < perm.length; i++) perm[i] = i;
    for (const s of sel) {
      const rc = rotate(s.center, g.normal, angle);
      const rn = rotate(s.normal, g.normal, angle);
      let best = -1;
      for (const t of sel) {
        if (dist(t.center, rc) < 1e-4 && dot(t.normal, rn) > 0.999) {
          best = t.id;
          break;
        }
      }
      if (best < 0) throw new Error(`${def.id}: grip ${g.name} does not map sticker ${s.id} onto the puzzle`);
      perm[s.id] = best;
    }
    const pieceSet = [...new Set(sel.map((s) => s.piece))].sort((a, b) => a - b);
    // A grip must move whole pieces.
    for (const pid of pieceSet) {
      for (const sid of pieces[pid].stickers) {
        if (!sel.some((s) => s.id === sid)) throw new Error(`${def.id}: grip ${g.name} splits piece ${pid}`);
      }
    }
    const src = Int32Array.from(sel, (s) => s.id);
    const dst = src.map((i) => perm[i]);
    return { ...g, index, stickers: sel.map((s) => s.id), pieces: pieceSet, perm, src, dst };
  });

  const gripByName = new Map<string, number>();
  grips.forEach((g) => {
    if (gripByName.has(g.name)) throw new Error(`${def.id}: duplicate grip name ${g.name}`);
    gripByName.set(g.name, g.index);
  });

  const faceStickers: number[][] = def.faces.map(() => []);
  for (const s of stickers) faceStickers[s.face].push(s.id);

  return { def, stickers, pieces, grips, gripByName, faceStickers, cuts };
}

export function collectCuts(def: PuzzleDef): { normal: Vec3; offset: number }[] {
  const cuts: { normal: Vec3; offset: number }[] = [];
  const add = (normal: Vec3, offset: number) => {
    if (!Number.isFinite(offset)) return;
    for (const c of cuts) {
      const d = dot(c.normal, normal);
      if (d > 1 - 1e-9 && Math.abs(c.offset - offset) < 1e-9) return;
      if (d < -1 + 1e-9 && Math.abs(c.offset + offset) < 1e-9) return;
    }
    cuts.push({ normal, offset });
  };
  for (const g of def.grips) {
    add(g.normal, g.lo);
    add(g.normal, g.hi);
  }
  return cuts;
}

/** The convex solid of one piece (faces as outward polygons), for rendering piece bodies. */
export function pieceSolid(puzzle: Puzzle, pieceId: number): Vec3[][] {
  const piece = puzzle.pieces[pieceId];
  if (piece.solid) return piece.solid;
  let faces: Vec3[][] = puzzle.def.faces.map((f) => f.polygon);
  puzzle.cuts.forEach((c, i) => {
    // Keep the side the piece is on: clipPolyhedron keeps signedDistance <= 0.
    const side = piece.signature[i];
    const pl = side > 0 ? { normal: c.normal.map((x) => -x) as Vec3, offset: -c.offset } : c;
    faces = clipPolyhedron(faces, pl);
  });
  return faces;
}
