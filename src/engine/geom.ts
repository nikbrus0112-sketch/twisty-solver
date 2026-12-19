/** Small 3D geometry toolkit used to generate puzzles from polyhedra and cut planes. */

export type Vec3 = [number, number, number];

export const EPS = 1e-6;

export const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const scale = (a: Vec3, s: number): Vec3 => [a[0] * s, a[1] * s, a[2] * s];
export const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
export const length = (a: Vec3): number => Math.sqrt(dot(a, a));
export const normalize = (a: Vec3): Vec3 => scale(a, 1 / length(a));
export const lerp = (a: Vec3, b: Vec3, t: number): Vec3 => add(a, scale(sub(b, a), t));
export const dist = (a: Vec3, b: Vec3): number => length(sub(a, b));

export function centroid(points: Vec3[]): Vec3 {
  let c: Vec3 = [0, 0, 0];
  for (const p of points) c = add(c, p);
  return scale(c, 1 / points.length);
}

/** Rotate v about the unit axis by angle (radians), right-hand rule (Rodrigues). */
export function rotate(v: Vec3, axis: Vec3, angle: number): Vec3 {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const k = axis;
  const kv = cross(k, v);
  const kdv = dot(k, v);
  return [
    v[0] * c + kv[0] * s + k[0] * kdv * (1 - c),
    v[1] * c + kv[1] * s + k[1] * kdv * (1 - c),
    v[2] * c + kv[2] * s + k[2] * kdv * (1 - c),
  ];
}

/** Plane: points p with dot(normal, p) = offset. normal is unit length. */
export interface Plane {
  normal: Vec3;
  offset: number;
}

export const signedDistance = (pl: Plane, p: Vec3): number => dot(pl.normal, p) - pl.offset;

/** Area of a planar polygon. */
export function polygonArea(poly: Vec3[]): number {
  let acc: Vec3 = [0, 0, 0];
  for (let i = 0; i < poly.length; i++) acc = add(acc, cross(poly[i], poly[(i + 1) % poly.length]));
  return length(acc) / 2;
}

/**
 * Split a convex polygon by a plane. Returns the part on the positive side and on the
 * negative side (either may be empty). Vertex order is preserved.
 */
export function splitPolygon(poly: Vec3[], pl: Plane): { pos: Vec3[]; neg: Vec3[] } {
  const pos: Vec3[] = [];
  const neg: Vec3[] = [];
  const d = poly.map((p) => signedDistance(pl, p));
  for (let i = 0; i < poly.length; i++) {
    const j = (i + 1) % poly.length;
    const a = poly[i];
    const b = poly[j];
    const da = d[i];
    const db = d[j];
    if (da >= -EPS) pos.push(a);
    if (da <= EPS) neg.push(a);
    if ((da > EPS && db < -EPS) || (da < -EPS && db > EPS)) {
      const m = lerp(a, b, da / (da - db));
      pos.push(m);
      neg.push(m);
    }
  }
  return { pos: dedupe(pos), neg: dedupe(neg) };
}

function dedupe(poly: Vec3[]): Vec3[] {
  const out: Vec3[] = [];
  for (const p of poly) {
    if (out.length === 0 || dist(out[out.length - 1], p) > EPS) out.push(p);
  }
  while (out.length > 1 && dist(out[0], out[out.length - 1]) <= EPS) out.pop();
  return out.length >= 3 ? out : [];
}

/** Keep only the part of a convex polygon on the side where signedDistance <= 0. */
export function clipPolygonInside(poly: Vec3[], pl: Plane): Vec3[] {
  return splitPolygon(poly, pl).neg;
}

/**
 * Clip a convex polyhedron (list of outward-wound faces) to the half-space
 * signedDistance(pl, p) <= 0, adding the cap face. Useful for building piece solids.
 */
export function clipPolyhedron(faces: Vec3[][], pl: Plane): Vec3[][] {
  const out: Vec3[][] = [];
  const capPts: Vec3[] = [];
  for (const f of faces) {
    const kept = clipPolygonInside(f, pl);
    if (kept.length >= 3 && polygonArea(kept) > EPS) out.push(kept);
    for (const p of kept) if (Math.abs(signedDistance(pl, p)) <= EPS) capPts.push(p);
  }
  const cap = convexPolygonFromPoints(capPts, pl.normal);
  if (cap.length >= 3 && polygonArea(cap) > EPS) out.push(cap);
  return out;
}

/** Order coplanar points into a convex polygon wound counter-clockwise around `normal`. */
export function convexPolygonFromPoints(points: Vec3[], normal: Vec3): Vec3[] {
  const uniq: Vec3[] = [];
  for (const p of points) if (!uniq.some((q) => dist(p, q) <= EPS * 10)) uniq.push(p);
  if (uniq.length < 3) return [];
  const c = centroid(uniq);
  const ref = Math.abs(normal[0]) < 0.9 ? ([1, 0, 0] as Vec3) : ([0, 1, 0] as Vec3);
  const u = normalize(cross(normal, ref));
  const v = cross(normal, u);
  return uniq
    .map((p) => ({ p, a: Math.atan2(dot(sub(p, c), v), dot(sub(p, c), u)) }))
    .sort((x, y) => x.a - y.a)
    .map((x) => x.p);
}

/** Outward unit normal of a CCW-wound (seen from outside) polygon. */
export function polygonNormal(poly: Vec3[]): Vec3 {
  let acc: Vec3 = [0, 0, 0];
  for (let i = 0; i < poly.length; i++) acc = add(acc, cross(poly[i], poly[(i + 1) % poly.length]));
  return normalize(acc);
}
