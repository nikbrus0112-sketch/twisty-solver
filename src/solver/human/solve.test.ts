import { describe, expect, it } from 'vitest';
import { applyMoves, isSolved, makeRng, makeShape, scramble, solvedState } from '../../engine';
import { solveHuman } from '.';

const CASES: [string, number][] = [
  ['cube-2', 20],
  ['cube-3', 20],
  ['pyraminx', 20],
  ['skewb', 20],
  ['cube-4', 3],
  ['cube-5', 2],
  ['megaminx', 2],
  ['cuboid-2x3x4', 10],
  ['cuboid-3x3x5', 5],
  ['cuboid-2x2x3', 5],
  ['cuboid-1x2x3', 5],
  ['cuboid-3x4x5', 2],
  ['cuboid-2x5x7', 2],
];

describe('solveHuman', () => {
  it.each(CASES)('%s: solves %i scrambles with every move in a labeled stage', (spec, n) => {
    const p = makeShape(spec);
    const rng = makeRng(123);
    for (let i = 0; i < n; i++) {
      const s = applyMoves(p, solvedState(p), scramble(p, rng));
      const r = solveHuman(p, s);
      expect(r.mode).toBe('human');
      expect(isSolved(p, applyMoves(p, s, r.moves))).toBe(true);
      // Stages cover the moves contiguously, in order.
      let at = 0;
      for (const st of r.stages) {
        expect(st.start).toBe(at);
        expect(st.end).toBeGreaterThanOrEqual(st.start);
        expect(st.label.length).toBeGreaterThan(0);
        at = st.end;
      }
      expect(at).toBe(r.moves.length);
    }
  }, 60000);

  it('solved input gives an empty solution', () => {
    const p = makeShape('cube-3');
    expect(solveHuman(p, solvedState(p)).moves).toEqual([]);
  });

  it('3x3 averages under 150 moves', () => {
    const p = makeShape('cube-3');
    const rng = makeRng(9);
    let total = 0;
    for (let i = 0; i < 20; i++) total += solveHuman(p, applyMoves(p, solvedState(p), scramble(p, rng))).moves.length;
    expect(total / 20).toBeLessThan(150);
  }, 60000);

  it('honors an abort signal', () => {
    const p = makeShape('cube-4');
    const ac = new AbortController();
    ac.abort();
    const s = applyMoves(p, solvedState(p), scramble(p, makeRng(1)));
    expect(() => solveHuman(p, s, { signal: ac.signal })).toThrow(/abort/i);
  });
});
