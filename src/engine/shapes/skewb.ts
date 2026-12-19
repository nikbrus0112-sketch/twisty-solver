import { type Vec3, normalize } from '../geom';
import type { PuzzleDef } from '../types';
import { makeCuboid, CUBE_PALETTE } from './cube';

/**
 * Skewb: a cube cut by the four planes through its centre perpendicular to the body
 * diagonals. Grips are the four fixed-corner turns (WCA-style): R = DRB corner,
 * U = ULB corner, L = DLF corner, B = DLB corner.
 */
export function makeSkewb(): PuzzleDef {
  const box = makeCuboid(2, 2, 2);
  const corner = (name: string, v: Vec3) => ({ name, normal: normalize(v), order: 3, lo: 0, hi: Infinity });
  return {
    id: 'skewb',
    label: 'Skewb',
    family: 'skewb',
    faces: box.faces,
    grips: [corner('R', [1, -1, -1]), corner('U', [-1, 1, -1]), corner('L', [-1, -1, 1]), corner('B', [-1, -1, -1])],
    palette: CUBE_PALETTE,
  };
}
