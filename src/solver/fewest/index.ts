import { solveHuman } from '../human';
import type { SolveResult, SolveStage, Solver } from '../types';
import { finishWithTwoPhase, reductionSolve } from './bigcube';
import { Aborted } from './coord';
import { solveKociemba } from './kociemba';
import { puzzleRotations, rotateState } from './model';
import { solveOptimal } from './small';
import { solveNxN } from './nxn';
import { solveHugeCube } from '../huge/solve';
import { solveCommutator } from '../commutator';
import { applyMove, type Move, type Puzzle, type State } from '../../engine';

/**
 * Fewest-moves solver. Owned by Stage 4 (plan/stage4.md).
 * - 2×2×2, Pyraminx, Skewb: provably optimal.
 * - 3×3×3: Kociemba two-phase (near-optimal).
 * - 4×4×4 to 6×6×6: fast greedy reduction (nxn.ts); 7×7×7 and up: commutator reduction (../huge).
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

  if (puzzle.def.family === 'megaminx') {
    // Pure 3-cycles (src/solver/commutator): ~300 moves in a few ms, vs ~480 moves in ~1 s
    // for the human method.
    const r = solveCommutator(puzzle, state, opts, 'fewest');
    return done(r.moves, r.stages, false);
  }

  const n = puzzle.def.family === 'cube' ? puzzle.def.dims![0] : 0;
  if (n >= 4 && n <= 6) {
    // Fast reduction on its own sticker grid (nxn.ts).
    try {
      const r = solveNxN(puzzle, state, opts);
      return done(r.moves, r.stages, false);
    } catch (e) {
      if (e instanceof Aborted) throw e;
      // Fall back to the slower path below.
    }
  }
  if (n >= 7) {
    // Pure-commutator reduction (src/solver/huge): far faster here, and shorter than the old path.
    const r = solveHugeCube(puzzle, state, opts);
    return done(r.moves, r.stages, false);
  }

  const human = puzzle.def.family === 'cuboid' ? bestVariant(puzzle, state, opts, check) : solveHuman(puzzle, state, opts);
  let moves = human.moves;
  let stages = human.stages;
  const dims = puzzle.def.dims;
  if (puzzle.def.family === 'cube' && dims && dims[0] >= 4) {
    // Reduction: the human method's centers, then pair edges and finish as a 3×3.
    const centers = human.stages.find((st) => st.label === 'Centers');
    // (Pairing gets stuck on the extra wing orbits of 6×6 and up, so only 4×4 and 5×5.)
    const red =
      centers && centers.start === 0 && dims[0] <= 5 ? reductionSolve(puzzle, state, human.moves.slice(0, centers.end), check) : null;
    if (red && red.moves.length < moves.length) {
      moves = red.moves;
      stages = red.stages;
    } else {
      // Fallback: keep the human solve and only finish its last part with two-phase.
      const r = finishWithTwoPhase(puzzle, state, moves, check);
      if (r) {
        moves = [...moves.slice(0, r.cut), ...r.tail];
        stages = [
          ...stages.filter((st) => st.start < r.cut).map((st) => ({ ...st, end: Math.min(st.end, r.cut) })),
          { label: '3×3 stage (two-phase)', start: r.cut, end: moves.length },
        ];
      }
    }
  }
  if (moves === human.moves) {
    return { ...done(moves, stages, false), note: 'No shorter solution found: same as the human method.' };
  }
  return done(moves, stages, false);
};

/**
 * Cheap puzzles: run the human method from several equivalent starts (whole-puzzle
 * rotations, and one free first move) and keep the shortest. Bounded by a time budget.
 */
function bestVariant(p: Puzzle, s: State, opts: Parameters<Solver>[2], check: () => void, budgetMs = 400): SolveResult {
  const t0 = performance.now();
  let best = solveHuman(p, s, opts);
  const consider = (moves: Move[], stages: SolveStage[]) => {
    if (moves.length < best.moves.length) best = { ...best, moves, stages };
  };
  const firstMoves: (Move | null)[] = [null];
  p.grips.forEach((g) => {
    for (let a = 1; a < g.order; a++) firstMoves.push({ grip: g.index, amount: a });
  });
  for (const first of firstMoves) {
    for (const rot of puzzleRotations(p)) {
      if (performance.now() - t0 > budgetMs) return best;
      check();
      const start = first ? applyMove(p, s, first) : s;
      if (!first && rot === puzzleRotations(p)[0]) continue;
      let r: SolveResult;
      try {
        r = solveHuman(p, rotateState(start, rot), opts);
      } catch {
        continue;
      }
      const back = r.moves.map((m) => rot.moveBack(m));
      const off = first ? 1 : 0;
      const stages = r.stages.map((st) => ({ ...st, start: st.start + off, end: st.end + off }));
      if (first) stages.unshift({ label: 'Setup', start: 0, end: 1 });
      consider(first ? [first, ...back] : back, stages);
    }
  }
  return best;
}
