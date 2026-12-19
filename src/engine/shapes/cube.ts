import type { Vec3 } from '../geom';
import type { FaceDef, GripDef, PuzzleDef } from '../types';
import { outward } from './util';

export const CUBE_PALETTE = ['#ffffff', '#ffd500', '#009b48', '#0046ad', '#b71234', '#ff5800'];
// face index: 0 U, 1 D, 2 F, 3 B, 4 R, 5 L

export const MAX_CUBE_SIZE = 100;
/** Above this size the fast grid builder is used (the generic one is too slow). */
export const FAST_BUILD_ABOVE = 10;

/** NxNxN cube. */
export function makeCube(n: number): PuzzleDef {
  return makeCuboid(n, n, n);
}

/**
 * x × y × z cuboid (x = width, left-right; y = height, up-down; z = depth, front-back).
 * A face whose two side lengths differ can only turn 180°.
 */
export function makeCuboid(x: number, y: number, z: number): PuzzleDef {
  for (const d of [x, y, z]) {
    if (!Number.isInteger(d) || d < 1 || d > MAX_CUBE_SIZE) {
      throw new Error(`Each dimension must be a whole number from 1 to ${MAX_CUBE_SIZE} (got ${d}).`);
    }
  }
  if (x === 1 && y === 1 && z === 1) throw new Error('A 1×1×1 has nothing to turn.');
  const [hx, hy, hz] = [x / 2, y / 2, z / 2];
  const box = (pts: Vec3[]) => outward(pts);
  const faces: FaceDef[] = [
    { name: 'U', color: 0, polygon: box([[-hx, hy, -hz], [hx, hy, -hz], [hx, hy, hz], [-hx, hy, hz]]) },
    { name: 'D', color: 1, polygon: box([[-hx, -hy, -hz], [hx, -hy, -hz], [hx, -hy, hz], [-hx, -hy, hz]]) },
    { name: 'F', color: 2, polygon: box([[-hx, -hy, hz], [hx, -hy, hz], [hx, hy, hz], [-hx, hy, hz]]) },
    { name: 'B', color: 3, polygon: box([[-hx, -hy, -hz], [hx, -hy, -hz], [hx, hy, -hz], [-hx, hy, -hz]]) },
    { name: 'R', color: 4, polygon: box([[hx, -hy, -hz], [hx, hy, -hz], [hx, hy, hz], [hx, -hy, hz]]) },
    { name: 'L', color: 5, polygon: box([[-hx, -hy, -hz], [-hx, hy, -hz], [-hx, hy, hz], [-hx, -hy, hz]]) },
  ];

  const grips: GripDef[] = [];
  // axis: [positive face, negative face, middle-slice name (follows negative face), size, order]
  const axes: [string, string, string, Vec3, number, number][] = [
    ['R', 'L', 'M', [1, 0, 0], x, y === z ? 4 : 2],
    ['U', 'D', 'E', [0, 1, 0], y, x === z ? 4 : 2],
    ['F', 'B', 'S', [0, 0, 1], z, x === y ? 4 : 2],
  ];
  for (const [pos, neg, mid, dir, size, order] of axes) {
    if (size === 1) continue;
    const h = size / 2;
    for (const [name, normal] of [
      [pos, dir],
      [neg, dir.map((v) => -v || 0) as Vec3],
    ] as [string, Vec3][]) {
      for (let k = 1; k <= Math.floor(size / 2); k++) {
        grips.push({
          name: k === 1 ? name : `${k}${name}`,
          normal,
          order,
          lo: h - k,
          hi: k === 1 ? Infinity : h - k + 1,
        });
      }
    }
    if (size % 2 === 1) {
      grips.push({ name: mid, normal: dir.map((v) => -v || 0) as Vec3, order, lo: -0.5, hi: 0.5 });
    }
  }

  const isCube = x === y && y === z;
  return {
    id: isCube ? `cube-${x}` : `cuboid-${x}x${y}x${z}`,
    label: isCube ? `${x}×${x}×${x}` : `${x}×${y}×${z}`,
    family: isCube ? 'cube' : 'cuboid',
    faces,
    grips,
    palette: CUBE_PALETTE,
    dims: [x, y, z],
  };
}
