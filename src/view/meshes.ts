// Three.js meshes for an engine puzzle: dark piece bodies plus inset colored stickers.
// Owned by Stage 2 (plan/stage2.md).
import * as THREE from 'three';
import { type Puzzle, type State, type Vec3, add, centroid, cross, dot, normalize, pieceSolid, polygonArea, scale, sub } from '../engine';

export interface PuzzleObject {
  root: THREE.Group;
  /** One group per piece; animate a turn by rotating the groups of its pieces. */
  pieceGroups: THREE.Group[];
  /** stickerMeshes[position] is the sticker shown at that position. */
  stickerMeshes: THREE.Mesh[];
  /** Radius of a sphere around the whole puzzle. */
  radius: number;
  /** Color index currently shown at each position (what the meshes display). */
  shown: Uint8Array;
  setColors(state: State): void;
  dispose(): void;
}

const BODY_COLOR = 0x15161a;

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

  const bodyMat = new THREE.MeshStandardMaterial({
    color: BODY_COLOR,
    roughness: 0.7,
    metalness: 0.1,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: 1,
    polygonOffsetUnits: 1,
  });
  const colorMats = puzzle.def.palette.map(
    (c, i) =>
      Object.assign(new THREE.MeshStandardMaterial({ color: new THREE.Color(c), roughness: 0.45, metalness: 0 }), {
        userData: { colorIndex: i },
      }),
  );

  const pieceGroups = puzzle.pieces.map((p) => {
    const g = new THREE.Group();
    g.name = `piece-${p.id}`;
    const body = new THREE.Mesh(polygonsGeometry(pieceSolid(puzzle, p.id)), bodyMat);
    g.add(body);
    root.add(g);
    return g;
  });

  const lift = radius * 0.002;
  const stickerMeshes = puzzle.stickers.map((s) => {
    const size = Math.sqrt(polygonArea(s.polygon));
    const poly = insetPolygon(s.polygon, s.normal, size * 0.06).map((v) => add(v, scale(s.normal, lift)));
    const m = new THREE.Mesh(polygonsGeometry([poly]), colorMats[s.color]);
    m.userData.position = s.id;
    pieceGroups[s.piece].add(m);
    return m;
  });

  const shown = new Uint8Array(puzzle.stickers.length);
  const obj: PuzzleObject = {
    root,
    pieceGroups,
    stickerMeshes,
    radius,
    shown,
    setColors(state) {
      for (let i = 0; i < state.length; i++) {
        const c = puzzle.stickers[state[i]].color;
        shown[i] = c;
        stickerMeshes[i].material = colorMats[c];
      }
    },
    dispose() {
      root.traverse((o) => {
        if (o instanceof THREE.Mesh) o.geometry.dispose();
      });
      bodyMat.dispose();
      colorMats.forEach((m) => m.dispose());
    },
  };
  for (let i = 0; i < shown.length; i++) shown[i] = puzzle.stickers[i].color;
  return obj;
}
