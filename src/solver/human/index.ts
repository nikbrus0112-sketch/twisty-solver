import type { Solver } from '../types';
import { solveHumanImpl } from './solve';

/** Human-method solver: stage-labeled, piece by piece. Owned by Stage 3 (plan/stage3.md). */
export const solveHuman: Solver = (puzzle, state, opts) => solveHumanImpl(puzzle, state, opts);
