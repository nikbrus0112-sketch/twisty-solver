import type { Puzzle } from '../engine';
import { solveFewest } from './fewest';
import { solveHuman } from './human';
import { solveHugeCube } from './huge/solve';
import type { SolveMode, Solver } from './types';

export * from './types';
export { solveHuman, solveFewest, solveHugeCube };

/** Cubes above this size go to the big-cube solver (src/solver/huge) in both modes. */
export const HUGE_ABOVE = 10;

function isHuge(p: Puzzle): boolean {
  return !!p.def.dims && Math.max(...p.def.dims) > HUGE_ABOVE;
}

export function getSolver(mode: SolveMode): Solver {
  const small = mode === 'human' ? solveHuman : solveFewest;
  return (puzzle, state, opts) => {
    if (!isHuge(puzzle)) return small(puzzle, state, opts);
    if (puzzle.def.family !== 'cube') {
      throw new Error(`Solving cuboids bigger than ${HUGE_ABOVE} per side isn't supported yet. Cubes go up to 100×100×100.`);
    }
    return { ...solveHugeCube(puzzle, state, opts), mode };
  };
}
