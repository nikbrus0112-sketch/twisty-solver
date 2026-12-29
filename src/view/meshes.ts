// Three.js meshes for an engine puzzle: dark piece bodies plus inset colored stickers.
// Owned by Stage 2 (plan/stage2.md).
import * as THREE from 'three';
import { type Puzzle, type State, type Vec3, add, centroid, cross, dot, normalize, pieceSolid, polygonArea, scale, sub } from '../engine';

export interface PuzzleObject {
  root: THREE.Group;
  /** One group per piece; animate a turn by rotating the groups of its pieces. */
  pieceGroups: THREE.Group[];
  /**
   * One mesh per piece holding its outer body and its stickers (vertex colors), so a 10×10
   * needs ~500 draw calls instead of ~1100. Stickers carry no userData.position; input picks
   * the sticker from the hit face's normal.
   */
  pieceMeshes: THREE.Mesh[];
  /** Palette index actually written into the vertex colors at a sticker position (for tests). */
  colorAt(position: number): number;
  /** Radius of a sphere around the whole puzzle. */
  radius: number;
  /** Color index currently shown at each position (what the meshes display). */
  shown: Uint8Array;
  setColors(state: State): void;
  /** Recolor only these positions (after a move: the grip's stickers). Faster than setColors on big puzzles. */
  setColorsAt?(state: State, positions: ArrayLike<number>): void;
  /**
   * Objects to rotate while grip `grip` turns. Without it the animator rotates the grip's
   * piece groups. `endTurn` is called when the turn ends (committed or snapped back).
   */
  beginTurn?(grip: number): THREE.Object3D[];
  endTurn?(): void;
  /** Sticker position and world point under a ray, for objects without per-piece meshes. */
  pick?(ray: THREE.Ray): { position: number; point: Vec3 } | null;
  /**
   * Show the inside faces of the pieces (the cut surfaces). They are only visible while a layer
   * is turning, and hiding them otherwise keeps big puzzles fast.
   */
  showInner(on: boolean): void;
  /** Outline these grips' layers on the surface; null or [] clears. Big puzzles only. */
  highlightGrips?(grips: number[] | null): void;
  dispose(): void;
}

const BODY_COLOR = 0x08090b;

/** Fan-triangulate convex polygons into one geometry. */
function polygonsGeometry(polys: Vec3[][]): THREE.BufferGeometry {
  const pos: number[] = [];
  for (const poly of polys) {
    for (let i = 1; i + 1 < poly.length; i++) pos.push(...poly[0], ...poly[i], ...poly[i + 1]);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

/**
 * Shrink a convex polygon (CCW seen from outside, around `normal`) by moving every edge
 * inward by `d`. Falls back to scaling toward the centroid if the miter gets too long.
 */
export function insetPolygon(poly: Vec3[], normal: Vec3, d: number): Vec3[] {
  const n = poly.length;
  const inward: Vec3[] = [];
  for (let i = 0; i < n; i++) inward.push(normalize(cross(normal, sub(poly[(i + 1) % n], poly[i]))));
  const out: Vec3[] = [];
  const c = centroid(poly);
  for (let i = 0; i < n; i++) {
    const e1 = inward[(i + n - 1) % n];
    const e2 = inward[i];
    const k = 1 + dot(e1, e2);
    if (k < 0.2) return poly.map((p) => add(c, scale(sub(p, c), 0.85)));
    out.push(add(poly[i], scale(add(e1, e2), d / k)));
  }
  // Inset must stay inside: every new vertex closer to the centroid than the old one.
  for (let i = 0; i < n; i++) {
    if (dot(sub(out[i], c), sub(poly[i], c)) <= 0) return poly.map((p) => add(c, scale(sub(p, c), 0.85)));
  }
  return out;
}

export function buildPuzzleObject(puzzle: Puzzle): PuzzleObject {
  const root = new THREE.Group();
  let radius = 0;
  for (const s of puzzle.stickers) for (const v of s.polygon) radius = Math.max(radius, Math.hypot(...v));

  // Inner (cut) faces: only shown while a layer turns.
  const innerMat = new THREE.MeshStandardMaterial({
    color: BODY_COLOR,
    roughness: 0.7,
    metalness: 0.1,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: 1,
    polygonOffsetUnits: 1,
  });
  // Outer body + stickers in one mesh, colored per vertex. Faces are wound outward, so back faces cull.
  const pieceMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0 });

  const palette = puzzle.def.palette.map((c) => new THREE.Color(c));
  const bodyColor = new THREE.Color(BODY_COLOR);

  // A body face is "outer" when it lies in one of the puzzle's face planes.
  const facePlanes = puzzle.def.faces.map((f) => {
    const n = normalize(cross(sub(f.polygon[1], f.polygon[0]), sub(f.polygon[2], f.polygon[0])));
    return { n, d: dot(n, f.polygon[0]) };
  });
  const isOuter = (poly: Vec3[]) =>
    facePlanes.some(({ n, d }) => poly.every((v) => Math.abs(dot(n, v) - d) < 1e-6));

  const lift = radius * 0.003;
  const innerMeshes: THREE.Mesh[] = [];
  const pieceMeshes: THREE.Mesh[] = [];
  const span: { attr: THREE.BufferAttribute; start: number; count: number }[] = [];

  const pieceGroups = puzzle.pieces.map((p) => {
    const g = new THREE.Group();
    g.name = `piece-${p.id}`;
    const solid = pieceSolid(puzzle, p.id);
    const pos: number[] = [];
    const col: number[] = [];
    const add3 = (poly: Vec3[], c: THREE.Color) => {
      for (let i = 1; i + 1 < poly.length; i++) {
        pos.push(...poly[0], ...poly[i], ...poly[i + 1]);
        for (let k = 0; k < 3; k++) col.push(c.r, c.g, c.b);
      }
    };
    for (const f of solid.filter(isOuter)) add3(f, bodyColor);
    const ranges: { sid: number; start: number; count: number }[] = [];
    for (const sid of p.stickers) {
      const st = puzzle.stickers[sid];
      const size = Math.sqrt(polygonArea(st.polygon));
      const poly = insetPolygon(st.polygon, st.normal, size * 0.06).map((v) => add(v, scale(st.normal, lift)));
      const start = pos.length / 3;
      add3(poly, palette[st.color]);
      ranges.push({ sid, start, count: pos.length / 3 - start });
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    const colorAttr = new THREE.Float32BufferAttribute(col, 3);
    geo.setAttribute('color', colorAttr);
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, pieceMat);
    g.add(mesh);
    pieceMeshes.push(mesh);
    for (const r of ranges) span[r.sid] = { attr: colorAttr, start: r.start, count: r.count };

    const inner = solid.filter((f) => !isOuter(f));
    if (inner.length) {
      const m = new THREE.Mesh(polygonsGeometry(inner), innerMat);
      m.visible = false;
      innerMeshes.push(m);
      g.add(m);
    }
    root.add(g);
    return g;
  });

  let innerShown = false;
  const shown = new Uint8Array(puzzle.stickers.length);
  for (let i = 0; i < shown.length; i++) shown[i] = puzzle.stickers[i].color;

  const obj: PuzzleObject = {
    root,
    pieceGroups,
    pieceMeshes,
    radius,
    shown,
    setColors(state) {
      const dirty = new Set<THREE.BufferAttribute>();
      for (let i = 0; i < state.length; i++) {
        const c = puzzle.stickers[state[i]].color;
        if (shown[i] === c) continue;
        shown[i] = c;
        const sp = span[i];
        const col = palette[c];
        for (let k = sp.start; k < sp.start + sp.count; k++) sp.attr.setXYZ(k, col.r, col.g, col.b);
        dirty.add(sp.attr);
      }
      for (const a of dirty) a.needsUpdate = true;
    },
    colorAt(position) {
      const sp = span[position];
      const r = sp.attr.getX(sp.start);
      const g = sp.attr.getY(sp.start);
      const b = sp.attr.getZ(sp.start);
      let best = -1;
      let bestD = Infinity;
      palette.forEach((c, i) => {
        const d = (c.r - r) ** 2 + (c.g - g) ** 2 + (c.b - b) ** 2;
        if (d < bestD) {
          bestD = d;
          best = i;
        }
      });
      return best;
    },
    showInner(on) {
      if (on === innerShown) return;
      innerShown = on;
      for (const m of innerMeshes) m.visible = on;
    },
    dispose() {
      root.traverse((o) => {
        if (o instanceof THREE.Mesh) o.geometry.dispose();
      });
      innerMat.dispose();
      pieceMat.dispose();
    },
  };
  return obj;
}
