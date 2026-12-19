import { describe, expect, it } from 'vitest';
import {
  type Move,
  type Puzzle,
  type State,
  applyMove,
  applyMoves,
  isSolved,
  makeRng,
  makeShape,
  parseMoves,
  scramble,
  solvedState,
} from '../../engine';
import { solveFewest } from '.';

/** Brute-force shortest solution length over every grip (for short scrambles only). */
function bruteLength(p: Puzzle, s: State, max: number): number {
  const moves: Move[] = [];
  p.grips.forEach((g) => {
    for (let a = 1; a < g.order; a++) moves.push({ grip: g.index, amount: a });
  });
  const dfs = (st: State, d: number, last: number): boolean => {
    if (d === 0) return isSolved(p, st);
    for (const m of moves) {
      if (m.grip === last) continue;
      if (dfs(applyMove(p, st, m), d - 1, m.grip)) return true;
    }
    return false;
  };
  for (let d = 0; d <= max; d++) if (dfs(s, d, -1)) return d;
  return Infinity;
}

describe('optimal small-puzzle solvers', () => {
  for (const spec of ['cube-2', 'pyraminx', 'skewb']) {
    it(`${spec}: solves random scrambles and marks them optimal`, () => {
      const p = makeShape(spec);
      const rng = makeRng(7);
      for (let i = 0; i < 30; i++) {
        const s = applyMoves(p, solvedState(p), scramble(p, rng));
        const r = solveFewest(p, s);
        expect(isSolved(p, applyMoves(p, s, r.moves))).toBe(true);
        expect(r.optimal).toBe(true);
        expect(r.moves.length).toBeLessThanOrEqual(spec === 'pyraminx' ? 15 : 11);
        const covered = r.stages.reduce((n, st) => n + st.end - st.start, 0);
        expect(covered).toBe(r.moves.length);
      }
    });

    it(`${spec}: matches brute force on short scrambles`, () => {
      const p = makeShape(spec);
      const rng = makeRng(3);
      for (let i = 0; i < 6; i++) {
        const s = applyMoves(p, solvedState(p), scramble(p, rng, 4));
        const r = solveFewest(p, s);
        expect(r.moves.length).toBe(bruteLength(p, s, 4));
      }
    });
  }

  it('solved state needs no moves', () => {
    for (const spec of ['cube-2', 'pyraminx', 'skewb', 'cube-3']) {
      const p = makeShape(spec);
      expect(solveFewest(p, solvedState(p)).moves).toEqual([]);
    }
  });
});

describe('3×3×3 two-phase', () => {
  it('solves scrambles in about 20 moves', () => {
    const p = makeShape('cube-3');
    const rng = makeRng(11);
    let total = 0;
    for (let i = 0; i < 10; i++) {
      const s = applyMoves(p, solvedState(p), scramble(p, rng));
      const r = solveFewest(p, s);
      expect(isSolved(p, applyMoves(p, s, r.moves))).toBe(true);
      expect(r.optimal).toBe(false);
      total += r.moves.length;
    }
    expect(total / 10).toBeLessThanOrEqual(22);
  });

  it('handles moved centers (slice moves in the scramble)', () => {
    const p = makeShape('cube-3');
    const s = applyMoves(p, solvedState(p), parseMoves(p, "M E S R U' M2 F E' B S2 L"));
    const r = solveFewest(p, s);
    expect(isSolved(p, applyMoves(p, s, r.moves))).toBe(true);
  });

  it('stops when cancelled', () => {
    const p = makeShape('cube-3');
    const ac = new AbortController();
    ac.abort();
    const s = applyMoves(p, solvedState(p), scramble(p, makeRng(1)));
    expect(() => solveFewest(p, s, { signal: ac.signal })).toThrow(/cancel/i);
  });
});

describe('best effort (big cubes, cuboids, Megaminx)', () => {
  for (const spec of ['cube-4', 'cuboid-2x3x4', 'megaminx']) {
    it(`${spec}: solves and is never longer than the human method`, async () => {
      const { solveHuman } = await import('../human');
      const p = makeShape(spec);
      const rng = makeRng(21);
      for (let i = 0; i < 2; i++) {
        const s = applyMoves(p, solvedState(p), scramble(p, rng));
        const r = solveFewest(p, s);
        expect(isSolved(p, applyMoves(p, s, r.moves))).toBe(true);
        expect(r.optimal).toBe(false);
        expect(r.moves.length).toBeLessThanOrEqual(solveHuman(p, s).moves.length);
        let at = 0;
        for (const st of r.stages) {
          expect(st.start).toBe(at);
          at = st.end;
        }
        expect(at).toBe(r.moves.length);
      }
    });
  }
});
