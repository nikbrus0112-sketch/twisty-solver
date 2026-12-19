import { type Vec3, centroid, dot, polygonNormal, sub } from '../geom';

/** Return the polygon wound so its normal points away from the origin (outward). */
export function outward(poly: Vec3[]): Vec3[] {
  const n = polygonNormal(poly);
  return dot(n, centroid(poly)) >= 0 ? poly : [...poly].reverse();
}

/** Order coplanar vertices of a convex face around their centroid, outward-wound. */
export function orderFace(verts: Vec3[]): Vec3[] {
  const c = centroid(verts);
  const n = c; // faces of origin-centred convex polyhedra: centroid direction is outward
  const ref = sub(verts[0], c);
  const other: Vec3 = [n[1] * ref[2] - n[2] * ref[1], n[2] * ref[0] - n[0] * ref[2], n[0] * ref[1] - n[1] * ref[0]];
  const sorted = verts
    .map((v) => {
      const d = sub(v, c);
      return { v, a: Math.atan2(dot(d, other), dot(d, ref)) };
    })
    .sort((a, b) => a.a - b.a)
    .map((x) => x.v);
  return outward(sorted);
}
