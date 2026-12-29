/**
 * Speed benchmark for the fewest-moves solver, for before/after comparisons.
 *
 *   npx tsx scripts/bench-speed.ts --out bench/after.json [--shapes cube-3,cube-4] [--mode fewest]
 *   npx tsx scripts/bench-speed.ts --compare bench/before.json bench/after.json > bench/RESULTS.md
 *
 * Each shape runs in its own Node process (so table building counts once, as in the app's
 * worker): the same seeded scrambles every time, each solution checked with isSolved.
 * Per shape it records every solve's time and length; "warm" excludes the first solve.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';

export const SUITE: [string, number][] = [
  ['cube-2', 50],
  ['pyraminx', 50],
  ['skewb', 50],
  ['cube-3', 50],
  ['cube-4', 10],
  ['cube-5', 10],
  ['cube-6', 5],
  ['cube-7', 5],
  ['cube-8', 3],
  ['cube-10', 3],
  ['cube-20', 3],
  ['cube-50', 2],
  ['cube-100', 2],
  ['cuboid-2x3x4', 10],
  ['cuboid-3x3x5', 5],
  ['megaminx', 5],
  ['pyraminx-5', 10],
  ['pyraminx-10', 3],
  ['skewb-3', 10],
  ['skewb-10', 3],
  ['megaminx-5', 5],
  ['megaminx-10', 3],
];

interface ShapeResult {
  shape: string;
  n: number;
  solved: number;
  ms: number[];
  moves: number[];
}

const argv = process.argv.slice(2);
const arg = (k: string) => {
  const i = argv.indexOf(`--${k}`);
  return i >= 0 ? argv[i + 1] : undefined;
};

async function runOne(shape: string, n: number, mode: string): Promise<ShapeResult> {
  const { applyMoves, isSolved, makeRng, makeShape, scramble, solvedState } = await import('../src/engine');
  const { getSolver } = await import('../src/solver');
  const p = makeShape(shape);
  const solver = getSolver(mode as 'fewest');
  const rng = makeRng(1);
  const out: ShapeResult = { shape, n, solved: 0, ms: [], moves: [] };
  for (let i = 0; i < n; i++) {
    const s = applyMoves(p, solvedState(p), scramble(p, rng));
    const t = performance.now();
    const r = solver(p, s);
    out.ms.push(performance.now() - t);
    out.moves.push(r.moves.length);
    if (isSolved(p, applyMoves(p, s, r.moves))) out.solved++;
  }
  return out;
}

const avg = (a: number[]) => a.reduce((x, y) => x + y, 0) / Math.max(1, a.length);
const fmtMs = (x: number) => (x >= 100 ? x.toFixed(0) : x >= 10 ? x.toFixed(1) : x.toFixed(2));

function compare(beforePath: string, afterPath: string) {
  const before: { meta: Record<string, string>; results: ShapeResult[] } = JSON.parse(readFileSync(beforePath, 'utf8'));
  const after: typeof before = JSON.parse(readFileSync(afterPath, 'utf8'));
  const lines: string[] = [];
  lines.push(`Before: ${before.meta.commit} · After: ${after.meta.commit} · ${after.meta.machine}`, '');
  lines.push(
    '| Shape | Scrambles | Before: first solve ms | After: first solve ms | Before: warm avg ms | After: warm avg ms | Warm speedup | Overall speedup | Before: avg moves | After: avg moves | Solved (after) |',
  );
  lines.push('|---|---|---|---|---|---|---|---|---|---|---|');
  let tb = 0;
  let ta = 0;
  for (const a of after.results) {
    const b = before.results.find((x) => x.shape === a.shape);
    if (!b) continue;
    const sb = b.ms.reduce((x, y) => x + y, 0);
    const sa = a.ms.reduce((x, y) => x + y, 0);
    tb += sb;
    ta += sa;
    const wb = avg(b.ms.slice(1));
    const wa = avg(a.ms.slice(1));
    lines.push(
      `| ${a.shape} | ${a.n} | ${fmtMs(b.ms[0])} | ${fmtMs(a.ms[0])} | ${fmtMs(wb)} | ${fmtMs(wa)} | ${(wb / wa).toFixed(1)}× | ${(sb / sa).toFixed(1)}× | ${avg(b.moves).toFixed(1)} | ${avg(a.moves).toFixed(1)} | ${a.solved}/${a.n} |`,
    );
  }
  lines.push('', `Whole suite: ${(tb / 1000).toFixed(1)} s before, ${(ta / 1000).toFixed(2)} s after, ${(tb / ta).toFixed(1)}× faster.`);
  console.log(lines.join('\n'));
}

async function main() {
  if (arg('one')) {
    const r = await runOne(arg('one')!, Number(arg('n')), arg('mode') ?? 'fewest');
    process.stdout.write(JSON.stringify(r));
    return;
  }
  if (argv[0] === '--compare') return compare(argv[1], argv[2]);
  const mode = arg('mode') ?? 'fewest';
  const only = arg('shapes')?.split(',');
  const results: ShapeResult[] = [];
  for (const [shape, n] of SUITE) {
    if (only && !only.includes(shape)) continue;
    const json = execFileSync(process.execPath, ['--import', 'tsx', process.argv[1], '--one', shape, '--n', String(n), '--mode', mode], {
      encoding: 'utf8',
      maxBuffer: 1 << 26,
    });
    const r: ShapeResult = JSON.parse(json);
    results.push(r);
    console.error(`${shape.padEnd(14)} solved ${r.solved}/${n}  ms avg ${fmtMs(avg(r.ms))}  moves avg ${avg(r.moves).toFixed(1)}`);
  }
  const commit = execFileSync('git', ['rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }).trim();
  const os = await import('node:os');
  const meta = { commit, mode, machine: `${os.cpus()[0].model}, ${os.cpus().length} cores, Node ${process.version}`, date: new Date().toISOString() };
  const out = arg('out');
  if (out) writeFileSync(out, JSON.stringify({ meta, results }, null, 1));
}

main();
