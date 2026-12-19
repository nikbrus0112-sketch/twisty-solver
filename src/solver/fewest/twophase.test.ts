import { describe, expect, it } from 'vitest';
import { applyMoves, isSolved, makeRng, makeShape, parseMoves, scramble, solvedState } from '../../engine';
import { solvable3, solveKociemba } from './kociemba';

describe('two-phase (cubie level)', () => {
  const p = makeShape('cube-3');

  it('solves random scrambles in at most 22 moves', () => {
    const rng = makeRng(7);
    for (let i = 0; i < 30; i++) {
      const s = applyMoves(p, solvedState(p), scramble(p, rng));
      const moves = solveKociemba(p, s);
      expect(isSolved(p, applyMoves(p, s, moves))).toBe(true);
      expect(moves.length).toBeLessThanOrEqual(22);
    }
  });

  it('handles slice moves (centers off home) and the superflip', () => {
    for (const alg of ["M E S R U2 F'", "U R2 F B R B2 R U2 L B2 R U' D' R2 F R' L B2 U2 F2"]) {
      const s = applyMoves(p, solvedState(p), parseMoves(p, alg));
      const moves = solveKociemba(p, s);
      expect(isSolved(p, applyMoves(p, s, moves))).toBe(true);
    }
  });

  it('rejects an unsolvable state', () => {
    const s = solvedState(p);
    // Swap the two stickers of one edge (a flipped edge).
    const uf = p.pieces.find((pc) => pc.stickers.length === 2)!.stickers;
    [s[uf[0]], s[uf[1]]] = [s[uf[1]], s[uf[0]]];
    expect(solvable3(p, s)).toBe(false);
    expect(() => solveKociemba(p, s)).toThrow();
  });
});
