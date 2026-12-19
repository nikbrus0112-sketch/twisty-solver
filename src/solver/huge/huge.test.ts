import { describe, expect, it } from 'vitest';
import { applyMoves, isSolved, makeRng, makeShape, scramble, solvedState } from '../../engine';
import { getSolver } from '../index';
import { library } from './library';
import { solveHugeCube } from './solve';

describe('3-cycle library', () => {
  for (const kind of ['generic', 'diag', 'tee', 'wing'] as const) {
    it(`${kind}: every 3-cycle of the orbit is covered`, () => {
      expect(library(kind).count).toBe((24 * 23 * 22) / 3);
    });
  }
});

describe('big-cube solver', () => {
  for (const n of [4, 5, 6, 7, 8, 9, 11, 12, 13]) {
    it(`solves ${n}×${n}×${n} (3 scrambles)`, () => {
      const p = makeShape(`cube-${n}`);
      for (let seed = 1; seed <= 3; seed++) {
        const s = applyMoves(p, solvedState(p), scramble(p, makeRng(seed * 31 + n)));
        const r = solveHugeCube(p, s);
        expect(isSolved(p, applyMoves(p, s, r.moves))).toBe(true);
        // Stages cover the moves in order.
        expect(r.stages[0].start).toBe(0);
        expect(r.stages[r.stages.length - 1].end).toBe(r.moves.length);
      }
    });
  }
  it('solves the solved cube with no moves', () => {
    const p = makeShape('cube-12');
    expect(solveHugeCube(p, solvedState(p)).moves.length).toBe(0);
  });
  it('solves 100×100×100 in a few seconds', () => {
    const p = makeShape('cube-100');
    const s = applyMoves(p, solvedState(p), scramble(p, makeRng(5)));
    const r = getSolver('fewest')(p, s);
    expect(r.mode).toBe('fewest');
    expect(r.ms).toBeLessThan(5000);
    expect(isSolved(p, applyMoves(p, s, r.moves))).toBe(true);
  }, 30000);
  it('says big cuboids are not supported', () => {
    const p = makeShape('cuboid-12x11x11');
    expect(() => getSolver('human')(p, solvedState(p))).toThrow(/cuboids bigger than 10/);
  });
});
