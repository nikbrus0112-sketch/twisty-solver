import { type Vec3, cross, dot, normalize, rotate, length } from '../geom';
import type { FaceDef, GripDef, PuzzleDef } from '../types';
import { orderFace } from './util';

const PHI = (1 + Math.sqrt(5)) / 2;

/** Megaminx: dodecahedron with a shallow cut parallel to each face. */
export function makeMegaminx(): PuzzleDef {
  // Dodecahedron vertices.
  const raw: Vec3[] = [];
  for (const a of [-1, 1]) for (const b of [-1, 1]) for (const c of [-1, 1]) raw.push([a, b, c]);
  for (const a of [-1, 1])
    for (const b of [-1, 1]) {
      raw.push([0, a / PHI, b * PHI]);
      raw.push([a / PHI, b * PHI, 0]);
      raw.push([a * PHI, 0, b / PHI]);
    }
  // Face normals = icosahedron vertices.
  const normalsRaw: Vec3[] = [];
  for (const a of [-1, 1])
    for (const b of [-1, 1]) {
      normalsRaw.push([0, a * PHI, b]);
      normalsRaw.push([a, 0, b * PHI]);
      normalsRaw.push([a * PHI, b, 0]);
    }
  // Rotate so one face points straight up.
  const up0 = normalize(normalsRaw[0]);
  const axis = normalize(cross(up0, [0, 1, 0]));
  const ang = Math.acos(dot(up0, [0, 1, 0]));
  const rot = (v: Vec3) => rotate(v, axis, ang);
  const verts = raw.map(rot);
  let normals = normalsRaw.map((n) => normalize(rot(n)));
  // Spin about y so a ring face points to +z (front).
  const ring = normals.filter((n) => n[1] > 0.3 && n[1] < 0.99);
  const az0 = Math.atan2(ring[0][0], ring[0][2]);
  const spin = (v: Vec3) => rotate(v, [0, 1, 0], -az0);
  const V = verts.map(spin);
  normals = normals.map(spin);

  const scale = 1.4;
  const faceVerts = normals.map((n) => {
    const ds = V.map((v) => dot(v, n));
    const max = Math.max(...ds);
    return V.filter((_, i) => ds[i] > max - 1e-6).map((v) => v.map((x) => x * scale) as Vec3);
  });
  const inradius = dot(faceVerts[0][0], normals[0]);
  const edge = length([
    faceVerts[0][0][0] - faceVerts[0][1][0],
    faceVerts[0][0][1] - faceVerts[0][1][1],
    faceVerts[0][0][2] - faceVerts[0][1][2],
  ]);
  void edge;

  const names = nameFaces(normals);
  const palette = [
    // 12 colours picked to stay apart on screen (no pale twins of yellow/green/blue).
    '#ffffff', '#16a34a', '#dc2626', '#7c3aed', '#facc15', '#1d4ed8',
    '#9ca3af', '#f472b6', '#a3e635', '#f97316', '#22d3ee', '#92400e',
  ];
  const order = ['U', 'F', 'R', 'L', 'BR', 'BL', 'D', 'DR', 'DL', 'B', 'DBR', 'DBL'];
  const faces: FaceDef[] = [];
  const grips: GripDef[] = [];
  const depth = 0.3 * scale;
  order.forEach((name, ci) => {
    const i = names.indexOf(name);
    faces.push({ name, color: ci, polygon: orderFace(faceVerts[i]) });
    grips.push({ name, normal: normals[i], order: 5, lo: inradius - depth, hi: Infinity });
  });
  return { id: 'megaminx', label: 'Megaminx', family: 'megaminx', faces, grips, palette };
}

function nameFaces(normals: Vec3[]): string[] {
  return normals.map((n) => {
    if (n[1] > 0.99) return 'U';
    if (n[1] < -0.99) return 'D';
    const az = (Math.round((Math.atan2(n[0], n[2]) * 180) / Math.PI / 36) * 36 + 360) % 360;
    if (n[1] > 0) return ({ 0: 'F', 72: 'R', 144: 'BR', 216: 'BL', 288: 'L' } as Record<number, string>)[az];
    return ({ 36: 'DR', 108: 'DBR', 180: 'B', 252: 'DBL', 324: 'DL' } as Record<number, string>)[az];
  });
}
