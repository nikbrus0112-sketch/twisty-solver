import { type Vec3, normalize, length } from '../geom';
import type { GripDef, PuzzleDef } from '../types';
import { outward } from './util';

/** Pyraminx: tetrahedron, each vertex axis cut at 1/3 and 2/3 of the height. */
export function makePyraminx(): PuzzleDef {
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
  return {
    id: 'pyraminx',
    label: 'Pyraminx',
    family: 'pyraminx',
    faces,
    grips,
    palette: ['#009b48', '#d62828', '#1d4ed8', '#ffd500'],
  };
}
