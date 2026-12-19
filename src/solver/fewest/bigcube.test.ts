import { describe, expect, it } from 'vitest';
import { type Move, applyMoves, invertMoves, isSolved, makeRng, makeShape, solvedState } from '../../engine';
import { finishWithTwoPhase, reducedTo3, reductionSolve } from './bigcube';

describe('big cube 3×3 stage via two-phase', () => {
  for (const n of [4, 5, 7]) {
    it(`cube-${n}: replaces the tail after the cube is reduced`, () => {
      const p = makeShape(`cube-${n}`);
      const rng = makeRng(n);
      const outer = ['R', 'L', 'U', 'D', 'F', 'B'].map((x) => p.gripByName.get(x)!);
      const inner = p.grips.filter((g) => !outer.includes(g.index)).map((g) => g.index);
      const pick = (gs: number[], k: number): Move[] =>
        Array.from({ length: k }, () => ({ grip: gs[Math.floor(rng() * gs.length)], amount: 1 + Math.floor(rng() * 3) }));
      const scr = [...pick(outer, 30), ...pick(inner, 6)];
      const s = applyMoves(p, solvedState(p), scr);
      expect(reducedTo3(p, s)).toBeNull();
      const naive = invertMoves(p, scr);
      const r = finishWithTwoPhase(p, s, naive)!;
      expect(r).not.toBeNull();
      expect(r.cut).toBeLessThanOrEqual(6);
      expect(r.tail.length).toBeLessThanOrEqual(22);
      expect(isSolved(p, applyMoves(p, s, [...naive.slice(0, r.cut), ...r.tail]))).toBe(true);
    });
  }

  it('skips reduced states with parity (4×4 single dedge swap is not 3×3-solvable)', () => {
    const p = makeShape('cube-4');
    // r2 on its own: centers and edges unpaired; reduced points must also be parity-free.
    const s = applyMoves(p, solvedState(p), [{ grip: p.gripByName.get('2R')!, amount: 2 }]);
    expect(reducedTo3(p, s)).toBeNull();
  });
});

describe('big cube reduction', () => {
  for (const spec of ['cube-4', 'cube-5']) {
    it(`${spec}: centers, edge pairing, two-phase, well under the human length`, async () => {
      const { solveHuman } = await import('../human');
      const { scramble } = await import('../../engine');
      const p = makeShape(spec);
      const s = applyMoves(p, solvedState(p), scramble(p, makeRng(5)));
      const h = solveHuman(p, s);
      const centers = h.stages.find((x) => x.label === 'Centers')!;
      const r = reductionSolve(p, s, h.moves.slice(0, centers.end), undefined, 60000)!;
      expect(r).not.toBeNull();
      expect(isSolved(p, applyMoves(p, s, r.moves))).toBe(true);
      expect(r.stages.map((x) => x.label)).toContain('Edge pairing');
      expect(r.moves.length).toBeLessThan(0.8 * h.moves.length);
    });
  }
});
