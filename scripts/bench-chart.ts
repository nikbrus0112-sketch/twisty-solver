/**
 * Before/after chart of the solver speed benchmark (scripts/bench-speed.ts), as an SVG.
 *
 *   npx tsx scripts/bench-chart.ts bench/v2/before.json bench/v2/after.json > bench/v2/speed.svg
 *
 * One row per puzzle: average time per solve (first solve included, so table building
 * counts), before (light dot) and after (dark dot), on a log scale, sorted by speedup.
 */
import { readFileSync } from 'node:fs';

interface ShapeResult {
  shape: string;
  n: number;
  solved: number;
  ms: number[];
  moves: number[];
}
interface Run {
  meta: Record<string, string>;
  results: ShapeResult[];
}

const [beforePath, afterPath] = process.argv.slice(2);
const before: Run = JSON.parse(readFileSync(beforePath, 'utf8'));
const after: Run = JSON.parse(readFileSync(afterPath, 'utf8'));
const avg = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;

function label(spec: string): string {
  let m = /^cube-(\d+)$/.exec(spec);
  if (m) return `${m[1]}×${m[1]}×${m[1]} cube`;
  m = /^cuboid-(\d+)x(\d+)x(\d+)$/.exec(spec);
  if (m) return `${m[1]}×${m[2]}×${m[3]} cuboid`;
  m = /^(pyraminx|skewb|megaminx)(?:-(\d+))?$/.exec(spec);
  if (m) {
    const name = m[1][0].toUpperCase() + m[1].slice(1);
    return m[2] ? `${name}, ${m[2]} layers` : name;
  }
  return spec;
}

const rows = after.results
  .map((a) => {
    const b = before.results.find((x) => x.shape === a.shape)!;
    const tb = avg(b.ms);
    const ta = avg(a.ms);
    return { name: label(a.shape), tb, ta, speed: tb / ta };
  })
  .sort((x, y) => y.speed - x.speed);

// Layout.
const W = 860;
const rowH = 26;
const left = 190;
const right = 120;
const top = 92;
const plotW = W - left - right;
const H = top + rows.length * rowH + 56;
const lo = 0.1;
const hi = 3000;
const x = (ms: number) => left + ((Math.log10(Math.max(lo, Math.min(hi, ms))) - Math.log10(lo)) / (Math.log10(hi) - Math.log10(lo))) * plotW;

const C = {
  surface: '#ffffff',
  text: '#191919',
  text2: '#666666',
  grid: '#e6e6e6',
  link: '#c4c4c4',
  before: '#84b9f3',
  after: '#1757ac',
};
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
const fmt = (ms: number) => (ms >= 100 ? ms.toFixed(0) : ms >= 10 ? ms.toFixed(1) : ms.toFixed(2)) + ' ms';
const font = `font-family="system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif"`;

const out: string[] = [];
out.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" ${font}>`);
out.push(`<rect width="${W}" height="${H}" fill="${C.surface}"/>`);
out.push(`<text x="24" y="34" font-size="20" font-weight="600" fill="${C.text}">Fewest-moves solver: time per solve, before and after</text>`);
out.push(
  `<text x="24" y="56" font-size="13" fill="${C.text2}">Average of every solve in the run, first one included (it builds the lookup tables). Same scrambles, same machine. Log scale.</text>`,
);
// Legend.
const ly = 78;
out.push(`<circle cx="${left}" cy="${ly}" r="6" fill="${C.before}"/><text x="${left + 12}" y="${ly + 4}" font-size="12" fill="${C.text}">Before (${esc(before.meta.commit)})</text>`);
out.push(`<circle cx="${left + 150}" cy="${ly}" r="6" fill="${C.after}"/><text x="${left + 162}" y="${ly + 4}" font-size="12" fill="${C.text}">After (${esc(after.meta.commit)})</text>`);
out.push(`<text x="${W - 24}" y="${ly + 4}" font-size="12" text-anchor="end" fill="${C.text2}">Speedup</text>`);

// Grid.
const plotTop = top - 6;
const plotBottom = top + rows.length * rowH - 6;
for (const t of [0.1, 1, 10, 100, 1000]) {
  const gx = x(t);
  out.push(`<line x1="${gx}" y1="${plotTop}" x2="${gx}" y2="${plotBottom}" stroke="${C.grid}" stroke-width="1"/>`);
  out.push(`<text x="${gx}" y="${plotBottom + 18}" font-size="12" text-anchor="middle" fill="${C.text2}">${t >= 1000 ? t / 1000 + ' s' : t + ' ms'}</text>`);
}

rows.forEach((r, i) => {
  const cy = top + i * rowH + 7;
  const xb = x(r.tb);
  const xa = x(r.ta);
  const same = r.speed < 1.3;
  out.push(`<text x="${left - 14}" y="${cy + 4}" font-size="13" text-anchor="end" fill="${C.text}">${esc(r.name)}</text>`);
  out.push(`<line x1="${Math.min(xa, xb)}" y1="${cy}" x2="${Math.max(xa, xb)}" y2="${cy}" stroke="${C.link}" stroke-width="2"/>`);
  out.push(`<circle cx="${xb}" cy="${cy}" r="6" fill="${C.before}" stroke="${C.surface}" stroke-width="2"><title>${esc(r.name)} before: ${fmt(r.tb)}</title></circle>`);
  out.push(`<circle cx="${xa}" cy="${cy}" r="6" fill="${C.after}" stroke="${C.surface}" stroke-width="2"><title>${esc(r.name)} after: ${fmt(r.ta)}</title></circle>`);
  const sp = same ? 'no real change' : `${r.speed >= 10 ? r.speed.toFixed(0) : r.speed.toFixed(1)}× faster`;
  out.push(`<text x="${W - 24}" y="${cy + 4}" font-size="13" text-anchor="end" fill="${same ? C.text2 : C.text}" font-weight="${same ? 400 : 600}">${sp}</text>`);
});
out.push(`<text x="${left + plotW / 2}" y="${plotBottom + 38}" font-size="12" text-anchor="middle" fill="${C.text2}">Average time per solve</text>`);
out.push(`<text x="24" y="${H - 10}" font-size="11" fill="${C.text2}">${esc(after.meta.machine)}</text>`);
out.push('</svg>');
console.log(out.join('\n'));
