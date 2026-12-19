import { describe, expect, it } from 'vitest';
import { type Vec3, clipPolyhedron, polygonArea, rotate, splitPolygon } from './geom';

const square: Vec3[] = [[-1, -1, 0], [1, -1, 0], [1, 1, 0], [-1, 1, 0]];

describe('geom', () => {
  it('splits a square in half', () => {
    const { pos, neg } = splitPolygon(square, { normal: [1, 0, 0], offset: 0 });
    expect(polygonArea(pos)).toBeCloseTo(2);
    expect(polygonArea(neg)).toBeCloseTo(2);
  });
  it('leaves a polygon whole when the plane misses it', () => {
    const { pos, neg } = splitPolygon(square, { normal: [1, 0, 0], offset: 5 });
    expect(pos).toEqual([]);
    expect(polygonArea(neg)).toBeCloseTo(4);
  });
  it('rotates by the right-hand rule', () => {
    const v = rotate([1, 0, 0], [0, 0, 1], Math.PI / 2);
    expect(v[0]).toBeCloseTo(0);
    expect(v[1]).toBeCloseTo(1);
  });
  it('clips a cube into a closed half-cube', () => {
    const c = 1;
    const faces: Vec3[][] = [
      [[c, -c, -c], [c, c, -c], [c, c, c], [c, -c, c]],
      [[-c, -c, -c], [-c, -c, c], [-c, c, c], [-c, c, -c]],
      [[-c, c, -c], [-c, c, c], [c, c, c], [c, c, -c]],
      [[-c, -c, -c], [c, -c, -c], [c, -c, c], [-c, -c, c]],
      [[-c, -c, c], [c, -c, c], [c, c, c], [-c, c, c]],
      [[-c, -c, -c], [-c, c, -c], [c, c, -c], [c, -c, -c]],
    ];
    const half = clipPolyhedron(faces, { normal: [1, 0, 0], offset: 0 });
    expect(half.length).toBe(6);
    const area = half.reduce((a, f) => a + polygonArea(f), 0);
    expect(area).toBeCloseTo(4 + 4 + 2 * 4); // 4 half-faces of 2 + full -x face 4 + cap 4
  });
});
