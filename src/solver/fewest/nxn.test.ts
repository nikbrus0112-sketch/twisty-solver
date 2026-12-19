import { describe, expect, it } from 'vitest';
import { applyMoves, isSolved, makeRng, makeShape, parseMoves, scramble, solvedState } from '../../engine';
import { solveNxN, tables } from './nxn';

describe('NxN reduction (nxn.ts)', () => {
  it('center commutator templates are pure 3-cycles', () => {
    for (const n of [4, 5, 6]) {
      const t = tables(n);
      const size = t.grid.size;
      const mv = (a: number, l: number, q: number) => a * 4 * n + l * 4 + (((q % 4) + 4) % 4);
      const inv = (m: number) => m - (m % 4) + ((4 - (m % 4)) % 4);
      for (const tp of t.ctemps.filter((_, i) => i % 7 === 0)) {
        for (let k = 0; k < tp.e.length; k += 5) {
          const [x, y, p, q, r] = tp.e.slice(k, k + 5);
          const C = mv(tp.I[0], tp.I[2], tp.gamma);
          const A = mv(tp.a, x, tp.alpha);
          const B = mv(tp.a, y, tp.beta);
          const seq = [A, C, B, inv(C), inv(A), C, inv(B), inv(C)];
          const f = (z: number) => seq.reduce((acc, m) => t.dst[m][acc], z);
          let moved = 0;
          for (let i = 0; i < size; i++) if (f(i) !== i) moved++;
          expect(moved).toBe(3);
          expect([f(q), f(p), f(r)]).toEqual([p, r, q]);
        }
      }
    }
  });

  it('solves random 4×4, 5×5 and 6×6 scrambles', () => {
    const rng = makeRng(3);
    for (const [n, count] of [
      [4, 6],
      [5, 4],
      [6, 2],
    ]) {
      const p = makeShape(`cube-${n}`);
      for (let i = 0; i < count; i++) {
        const s = applyMoves(p, solvedState(p), scramble(p, rng));
        const r = solveNxN(p, s);
        expect(isSolved(p, applyMoves(p, s, r.moves))).toBe(true);
        expect(r.stages[0].start).toBe(0);
        expect(r.stages[r.stages.length - 1].end).toBe(r.moves.length);
      }
    }
  });

  it('handles middle-slice turns and whole-cube rotations in the scramble', () => {
    const p5 = makeShape('cube-5');
    const s5 = applyMoves(p5, solvedState(p5), parseMoves(p5, "M E S 2R U Rw 2F' D2"));
    expect(isSolved(p5, applyMoves(p5, s5, solveNxN(p5, s5).moves))).toBe(true);
    const p4 = makeShape('cube-4');
    // Every layer of one axis turned = the whole cube rotated; still solved.
    const s4 = applyMoves(p4, solvedState(p4), parseMoves(p4, "R 2R 2L L' U F"));
    expect(isSolved(p4, applyMoves(p4, s4, solveNxN(p4, s4).moves))).toBe(true);
  });
});
