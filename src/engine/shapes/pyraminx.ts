import { type Vec3, normalize, length } from '../geom';
import type { GripDef, PuzzleDef } from '../types';
import { sizedMeta } from './sizes';
import { outward } from './util';

/**
 * Pyraminx: tetrahedron, each vertex axis cut into `size` equal layers (default 3).
 * Size 3 keeps standard notation (u = tip, U = tip + middle). Other sizes use single slices
 * counted from the vertex: U, 2U, 3U... The slice touching the opposite face is left out,
 * as turning it equals turning everything else.
 */
export function makePyraminx(size = 3): PuzzleDef {
  const meta = sizedMeta('pyraminx', size);
  const R = 1.6;
  const r = (Math.sqrt(8) / 3) * R;
  const yb = -R / 3;
  const U: Vec3 = [0, R, 0];
  const L: Vec3 = [(-r * Math.sqrt(3)) / 2, yb, r / 2];
  const Rv: Vec3 = [(r * Math.sqrt(3)) / 2, yb, r / 2];
  const B: Vec3 = [0, yb, -r];
  const faces = [
    { name: 'F', color: 0, polygon: outward([U, L, Rv]) },
    { name: 'L', color: 1, polygon: outward([U, B, L]) },
    { name: 'R', color: 2, polygon: outward([U, Rv, B]) },
    { name: 'D', color: 3, polygon: outward([L, Rv, B]) },
  ];
  const height = R + R / 3;
  const grips: GripDef[] = [];
  for (const [name, v] of [
    ['U', U],
    ['L', L],
    ['R', Rv],
    ['B', B],
  ] as [string, Vec3][]) {
    const n = normalize(v);
    const top = length(v);
    grips.push({ name: name.toLowerCase(), normal: n, order: 3, lo: top - height / 3, hi: Infinity });
    // Uppercase = tip + middle layer (standard notation), lowercase = tip only.
    grips.push({ name, normal: n, order: 3, lo: top - (2 * height) / 3, hi: Infinity });
  }
  if (size !== 3) {
    grips.length = 0;
    for (const [name, v] of [['U', U], ['L', L], ['R', Rv], ['B', B]] as [string, Vec3][]) {
      const n = normalize(v);
      const top = length(v);
      for (let k = 1; k < size; k++) {
        const lo = top - (k * height) / size;
        const hi = k === 1 ? Infinity : top - ((k - 1) * height) / size;
        grips.push({ name: k === 1 ? name : `${k}${name}`, normal: n, order: 3, lo, hi });
      }
    }
  }
  return {
    ...meta,
    family: 'pyraminx',
    faces,
    grips,
    palette: ['#009b48', '#d62828', '#1d4ed8', '#ffd500'],
  };
}
