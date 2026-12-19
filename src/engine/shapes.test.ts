import { describe, expect, it } from 'vitest';
import { CATALOG, makeShape } from './shapes';
import { applyMoves, solvedState } from './state';

const counts: [string, number][] = [
  ['pyraminx', 36],
  ['skewb', 30],
  ['megaminx', 132],
  ['cuboid-2x3x4', 52],
  ['cube-7', 294],
  ['cube-10', 600],
  ['cuboid-1x3x3', 30],
];

describe('shapes', () => {
  it.each(counts)('%s has %i stickers', (spec, n) => {
    expect(makeShape(spec).stickers.length).toBe(n);
  });
  it.each(CATALOG.map((c) => c.spec))('%s: each grip to its order is identity', (spec) => {
    const p = makeShape(spec);
    p.grips.forEach((g, i) => {
      const s = applyMoves(p, solvedState(p), Array(g.order).fill({ grip: i, amount: 1 }));
      expect([...s]).toEqual([...solvedState(p)]);
    });
  });
  it('cuboid faces with unequal sides only turn 180°', () => {
    const p = makeShape('cuboid-2x3x4');
    expect(p.grips.every((g) => g.order === 2)).toBe(true);
    const q = makeShape('cuboid-3x3x5');
    expect(q.grips[q.gripByName.get('F')!].order).toBe(4);
    expect(q.grips[q.gripByName.get('R')!].order).toBe(2);
  });
  it.each(['cube-0', 'cube-11', 'cuboid-0x3x3', 'cuboid-1x1x1', 'cube-2.5', 'hexagon'])('rejects %s', (spec) => {
    expect(() => makeShape(spec)).toThrow();
  });
});
