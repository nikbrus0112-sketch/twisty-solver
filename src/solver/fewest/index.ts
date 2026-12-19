import { solveHuman } from '../human';
import type { SolveResult, SolveStage, Solver } from '../types';
import { finishWithTwoPhase } from './bigcube';
import { Aborted } from './coord';
import { solveKociemba } from './kociemba';
import { solveOptimal } from './small';

/**
 * Fewest-moves solver. Owned by Stage 4 (plan/stage4.md).
 * - 2×2×2, Pyraminx, Skewb: provably optimal.
 * - 3×3×3: Kociemba two-phase (near-optimal).
 * - Everything else: best effort, never longer than the human method.
 */
export const solveFewest: Solver = (puzzle, state, opts = {}) => {
  const t0 = performance.now();
  const check = () => {
    if (opts.signal?.aborted) throw new Aborted();
  };
  check();
  const done = (moves: SolveResult['moves'], stages: SolveStage[], optimal: boolean): SolveResult => ({
    mode: 'fewest',
    moves,
    stages: stages.filter((st) => st.end > st.start),
    optimal,
    ms: performance.now() - t0,
  });

  const opt = solveOptimal(puzzle, state, check);
  if (opt) return done(opt.moves, opt.stages, true);
  if (puzzle.def.id === 'cube-3') {
    const moves = solveKociemba(puzzle, state, { check });
    return done(moves, [{ label: 'Two-phase solve', start: 0, end: moves.length }], false);
  }

  const human = solveHuman(puzzle, state, opts);
  let moves = human.moves;
  let stages = human.stages;
  const dims = puzzle.def.dims;
  if (puzzle.def.family === 'cube' && dims && dims[0] >= 4) {
    const r = finishWithTwoPhase(puzzle, state, moves, check);
    if (r) {
      moves = [...moves.slice(0, r.cut), ...r.tail];
      stages = [
        ...stages.filter((st) => st.start < r.cut).map((st) => ({ ...st, end: Math.min(st.end, r.cut) })),
        { label: '3×3 stage (two-phase)', start: r.cut, end: moves.length },
      ];
    }
  }
  return done(moves, stages, false);
};
