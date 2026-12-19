import { solveFewest } from './fewest';
import { solveHuman } from './human';
import type { SolveMode, Solver } from './types';

export * from './types';
export { solveHuman, solveFewest };

export function getSolver(mode: SolveMode): Solver {
  return mode === 'human' ? solveHuman : solveFewest;
}
