import type { Move, Puzzle } from '../engine/types';
import type { State } from '../engine/state';

export type SolveMode = 'human' | 'fewest';

/** A labeled run of moves inside a solution: moves[start..end) belong to `label`. */
export interface SolveStage {
  label: string;
  start: number;
  end: number;
}

export interface SolveResult {
  mode: SolveMode;
  /** Atomic moves; applying them to the input state gives a solved state (isSolved). */
  moves: Move[];
  /** Covers moves contiguously, in order. Human mode: one per method stage. Fewest mode may use one. */
  stages: SolveStage[];
  /** True only when the solution is proven shortest (fewest mode on small puzzles). */
  optimal: boolean;
  /** Wall-clock time spent solving. */
  ms: number;
  /** Optional remark for the UI, e.g. fewest mode found nothing shorter than the human method. */
  note?: string;
}

export interface SolveOptions {
  /** Abort a long solve; solvers check it between steps and throw an AbortError. */
  signal?: AbortSignal;
  /** Progress 0..1, called occasionally. */
  onProgress?: (fraction: number, note?: string) => void;
}

export type Solver = (puzzle: Puzzle, state: State, opts?: SolveOptions) => SolveResult;
