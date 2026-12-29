import { type Puzzle, sizeInfo } from '../engine';
import { solveCommutator } from './commutator';
import { solveFewest } from './fewest';
import { solveHuman } from './human';
import { solveHugeCube } from './huge/solve';
import type { SolveMode, Solver } from './types';

export * from './types';
export { solveHuman, solveFewest, solveHugeCube, solveCommutator };

/** Cubes above this size go to the big-cube solver (src/solver/huge) in both modes. */
export const HUGE_ABOVE = 10;

function isHuge(p: Puzzle): boolean {
  return !!p.def.dims && Math.max(...p.def.dims) > HUGE_ABOVE;
}

/** A Pyraminx, Skewb or Megaminx with a non-default layer count. */
function isResized(p: Puzzle): boolean {
  return p.def.size !== undefined && p.def.size !== sizeInfo(p.def.family)!.defaultSize;
}

export function getSolver(mode: SolveMode): Solver {
  const small = mode === 'human' ? solveHuman : solveFewest;
  return (puzzle, state, opts) => {
    if (isResized(puzzle)) return solveCommutator(puzzle, state, opts, mode);
    if (!isHuge(puzzle)) return small(puzzle, state, opts);
    if (puzzle.def.family !== 'cube') {
      throw new Error(`Solving cuboids bigger than ${HUGE_ABOVE} per side isn't supported yet. Cubes go up to 100×100×100.`);
    }
    return { ...solveHugeCube(puzzle, state, opts), mode };
  };
}
