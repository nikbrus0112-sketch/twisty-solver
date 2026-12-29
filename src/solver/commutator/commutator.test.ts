import { describe, expect, it } from 'vitest';
import { applyMoves, isSolved, makeRng, makeShape, scramble, SHAPE_SIZES, shapeSpec, solvedState } from '../../engine';
import { getSolver } from '../index';

describe('every size of the non-cube shapes', () => {
  for (const { family, min, max } of SHAPE_SIZES) {
    for (let size = min; size <= max; size++) {
      it(`${family} ${size}: turns are permutations and both modes solve a scramble`, () => {
        const p = makeShape(shapeSpec(family, size));
        for (const g of p.grips) expect(new Set(g.perm).size).toBe(p.stickers.length);
        for (const [seed, mode] of [[1, 'human'], [2, 'fewest']] as const) {
          const start = applyMoves(p, solvedState(p), scramble(p, makeRng(seed * 31 + size)));
          const r = getSolver(mode)(p, start);
          expect(isSolved(p, applyMoves(p, start, r.moves))).toBe(true);
          expect(r.stages.reduce((at, st) => (st.start === at ? st.end : -1), 0)).toBe(r.moves.length);
        }
      }, 60000);
    }
  }
});

describe('shape sizes', () => {
  it('plain names are the default size, and sizes outside 2..10 are refused', () => {
    expect(shapeSpec('megaminx', 3)).toBe('megaminx');
    expect(makeShape('skewb-2')).toBe(makeShape('skewb'));
    expect(() => makeShape('pyraminx-11')).toThrow(/2 to 10/);
    expect(() => makeShape('megaminx-1')).toThrow(/2 to 10/);
  });
});
