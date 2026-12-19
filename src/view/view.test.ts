import { describe, expect, it } from 'vitest';
import { type Vec3, makeShape, polygonArea } from '../engine';
import { shortestSteps } from './animator';
import { dragToMove, keyToMove } from './input';
import { insetPolygon } from './meshes';

describe('view helpers', () => {
  it('turns the short way round', () => {
    expect(shortestSteps(1, 4)).toBe(1);
    expect(shortestSteps(3, 4)).toBe(-1);
    expect(shortestSteps(2, 4)).toBe(2);
    expect(shortestSteps(4, 5)).toBe(-1);
    expect(shortestSteps(1, 2)).toBe(1);
  });

  it('maps keys to moves', () => {
    const p = makeShape('cube-4');
    const R = p.gripByName.get('R')!;
    expect(keyToMove(p, 'r', false, 0)).toEqual({ grip: R, amount: 1 });
    expect(keyToMove(p, 'R', true, 0)).toEqual({ grip: R, amount: 3 });
    expect(keyToMove(p, 'r', false, 2)).toEqual({ grip: p.gripByName.get('2R')!, amount: 1 });
    expect(keyToMove(p, 'q', false, 0)).toBeNull();
    const c = makeShape('cuboid-2x3x4');
    expect(keyToMove(c, 'u', true, 0)).toEqual({ grip: c.gripByName.get('U')!, amount: 1 });
  });

  it('picks the drag turn from screen direction', () => {
    const p = makeShape('cube-3');
    // Orthographic view straight at the F face: x right, y up (screen y grows down).
    const project = (v: Vec3): [number, number] => [v[0] * 100, -v[1] * 100];
    const pos = p.stickers.find((s) => s.normal[2] > 0.9 && Math.abs(s.center[0] - 1) < 0.1 && Math.abs(s.center[1]) < 0.1)!;
    const R = p.gripByName.get('R')!;
    // Upward drag on the right column of F is R (F stickers go up to U).
    expect(dragToMove(p, pos.id, pos.center, [0, -1], project)).toEqual({ grip: R, amount: 1 });
    expect(dragToMove(p, pos.id, pos.center, [0, 1], project)).toEqual({ grip: R, amount: 3 });
    // Sideways drag on the middle row turns E.
    const E = p.gripByName.get('E')!;
    expect(dragToMove(p, pos.id, pos.center, [1, 0], project)?.grip).toBe(E);
  });

  it('insets sticker polygons', () => {
    const sq: Vec3[] = [[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0]];
    const out = insetPolygon(sq, [0, 0, 1], 0.1);
    expect(polygonArea(out)).toBeCloseTo(0.64, 6);
  });
});
