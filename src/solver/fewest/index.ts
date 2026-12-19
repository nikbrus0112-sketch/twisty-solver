import type { Solver } from '../types';
import { Aborted } from './coord';
import { solveKociemba } from './kociemba';
import { solveOptimal } from './small';

/** Fewest-moves solver. Owned by Stage 4 (plan/stage4.md). */
export const solveFewest: Solver = (puzzle, state, opts = {}) => {
  const t0 = performance.now();
  const check = () => {
    if (opts.signal?.aborted) throw new Aborted();
  };
  check();
  const opt = solveOptimal(puzzle, state, check);
  if (opt) return { mode: 'fewest', moves: opt.moves, stages: opt.stages, optimal: true, ms: performance.now() - t0 };
  if (puzzle.def.id === 'cube-3') {
    const moves = solveKociemba(puzzle, state, { check });
    return {
      mode: 'fewest',
      moves,
      stages: [{ label: 'Two-phase solve', start: 0, end: moves.length }],
      optimal: false,
      ms: performance.now() - t0,
    };
  }
  throw new Error(`Fewest-moves solving for ${puzzle.def.label} is not ready yet`);
};
