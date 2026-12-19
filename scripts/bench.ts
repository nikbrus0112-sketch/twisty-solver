/**
 * Solver benchmark. Usage:
 *   npx tsx scripts/bench.ts --mode human --shapes cube-3,pyraminx --n 200 [--seed 1]
 * Prints one line per shape: solved X/N, avg/max moves, avg/max ms. Exit 1 if any fail.
 */
import { applyMoves, isSolved, makeRng, makeShape, scramble, solvedState } from '../src/engine';
import { getSolver, type SolveMode } from '../src/solver';

const args = new Map<string, string>();
for (let i = 2; i < process.argv.length; i += 2) args.set(process.argv[i].replace(/^--/, ''), process.argv[i + 1]);
const mode = (args.get('mode') ?? 'human') as SolveMode;
const shapes = (args.get('shapes') ?? 'cube-3').split(',');
const n = Number(args.get('n') ?? 20);
const seed = Number(args.get('seed') ?? 1);
const solver = getSolver(mode);
let failed = false;
for (const spec of shapes) {
  const p = makeShape(spec);
  const rng = makeRng(seed);
  let ok = 0;
  let movesSum = 0;
  let movesMax = 0;
  let msSum = 0;
  let msMax = 0;
  for (let i = 0; i < n; i++) {
    const s = applyMoves(p, solvedState(p), scramble(p, rng));
    const t = performance.now();
    try {
      const r = solver(p, s);
      const ms = performance.now() - t;
      if (isSolved(p, applyMoves(p, s, r.moves))) ok++;
      movesSum += r.moves.length;
      movesMax = Math.max(movesMax, r.moves.length);
      msSum += ms;
      msMax = Math.max(msMax, ms);
    } catch (e) {
      console.error(`${spec} #${i}: ${(e as Error).message}`);
    }
  }
  if (ok < n) failed = true;
  console.log(
    `${spec.padEnd(14)} ${mode.padEnd(6)} solved ${ok}/${n}  moves avg ${(movesSum / n).toFixed(1)} max ${movesMax}  ms avg ${(msSum / n).toFixed(0)} max ${msMax.toFixed(0)}`,
  );
}
process.exit(failed ? 1 : 0);
