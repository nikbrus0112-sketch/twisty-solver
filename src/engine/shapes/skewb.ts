import { type Vec3, normalize } from '../geom';
import type { GripDef, PuzzleDef } from '../types';
import { makeCuboid, CUBE_PALETTE } from './cube';
import { sizedMeta } from './sizes';

/**
 * Skewb: a cube cut by planes perpendicular to the four body diagonals, `size` layers per
 * diagonal (default 2, one cut through the centre). Grips are the fixed-corner turns
 * (WCA-style): R = DRB corner, U = ULB corner, L = DLF corner, B = DLB corner; deeper slices
 * are 2R, 3R... The slice farthest from each corner is left out (it equals turning the rest).
 */
export function makeSkewb(size = 2): PuzzleDef {
  const meta = sizedMeta('skewb', size);
  const box = makeCuboid(2, 2, 2);
  // Cut k of size-1 along a diagonal; evenly spaced lines on every face.
  const offset = (k: number) => ((2 * k) / size - 1) / Math.sqrt(3);
  const corners: [string, Vec3][] = [['R', [1, -1, -1]], ['U', [-1, 1, -1]], ['L', [-1, -1, 1]], ['B', [-1, -1, -1]]];
  const grips: GripDef[] = [];
  for (const [name, v] of corners) {
    for (let j = 1; j < size; j++) {
      grips.push({
        name: j === 1 ? name : `${j}${name}`,
        normal: normalize(v),
        order: 3,
        lo: offset(size - j),
        hi: j === 1 ? Infinity : offset(size - j + 1),
      });
    }
  }
  return { ...meta, family: 'skewb', faces: box.faces, grips, palette: CUBE_PALETTE };
}
