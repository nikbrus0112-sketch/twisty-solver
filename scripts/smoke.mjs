// Headless smoke test for the viewer (plan/stage2.md, phases 2.1–2.3).
// Usage: npm run build && node scripts/smoke.mjs [2.1|2.2|2.3|5|6.2 ...]   (default: all)
// Stage 5 options: SHAPES=cube-3,pyraminx MODES=human,fewest node scripts/smoke.mjs 5
// Serves dist/ on a local port, drives it with Playwright's Chromium, saves screenshots
// to scripts/out/, and exits 1 on any failure.
import { createServer } from 'node:http';
import { readFile, mkdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { extname, join, normalize, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const here = dirname(fileURLToPath(import.meta.url));
const dist = join(here, '..', 'dist');
const out = join(here, 'out');
const phases = process.argv.slice(2).length ? process.argv.slice(2) : ['2.1', '2.2', '2.3', '5', '6.2'];

const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png' };
const server = createServer(async (req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^([/\\])+/, '') || 'index.html';
  try {
    const body = await readFile(join(dist, path));
    res.writeHead(200, { 'content-type': types[extname(path)] ?? 'application/octet-stream' });
    res.end(body);
  } catch {
    res.writeHead(404).end();
  }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const url = `http://127.0.0.1:${server.address().port}/`;
await mkdir(out, { recursive: true });

let failures = 0;
const check = (ok, msg) => {
  console.log(`${msg}: ${ok ? 'ok' : 'FAIL'}`);
  if (!ok) failures++;
};

const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1100, height: 750 } });
const consoleErrors = [];
page.on('console', (m) => m.type() === 'error' && consoleErrors.push(m.text()));
page.on('pageerror', (e) => consoleErrors.push(String(e)));
await page.goto(url);
await page.waitForFunction(() => window.__app && window.__app.puzzle);

/** Screenshot the 3D viewport; returns the pixel standard deviation (0 = blank). */
async function shot(name) {
  await page.waitForTimeout(150);
  const buf = await page.locator('#viewport').screenshot({ path: join(out, `${name}.png`) });
  return page.evaluate(async (b64) => {
    const img = await createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob());
    const c = new OffscreenCanvas(img.width, img.height);
    const ctx = c.getContext('2d');
    ctx.drawImage(img, 0, 0);
    const d = ctx.getImageData(0, 0, img.width, img.height).data;
    let sum = 0, sq = 0, n = 0;
    for (let i = 0; i < d.length; i += 16) {
      const v = (d[i] + d[i + 1] + d[i + 2]) / 3;
      sum += v; sq += v * v; n++;
    }
    const mean = sum / n;
    return Math.sqrt(sq / n - mean * mean);
  }, buf.toString('base64'));
}

function expectedStickers(spec) {
  let m = /^cube-(\d+)$/.exec(spec);
  if (m) return 6 * m[1] * m[1];
  m = /^cuboid-(\d+)x(\d+)x(\d+)$/.exec(spec);
  if (m) {
    const [a, b, c] = m.slice(1).map(Number);
    return 2 * (a * b + b * c + a * c);
  }
  return { pyraminx: 36, skewb: 30, megaminx: 132 }[spec];
}

if (phases.includes('2.1')) {
  console.log('--- 2.1 renderer');
  const sd = await shot('2.1');
  check(sd > 8, `screenshot non-blank (pixel std ${sd.toFixed(1)})`);
  check((await page.getAttribute('#viewport', 'data-stickers')) === '54', '3x3 shows 54 stickers');
}

if (phases.includes('2.2')) {
  console.log('--- 2.2 shape picker');
  const specs = await page.$$eval('button.chip', (bs) => bs.map((b) => b.dataset.spec));
  for (const spec of specs) {
    await page.click(`button.chip[data-spec="${spec}"]`);
    const got = Number(await page.getAttribute('#viewport', 'data-stickers'));
    const sd = await shot(`2.2-${spec}`);
    check(got === expectedStickers(spec) && sd > 8, `${spec}: ${got} stickers (want ${expectedStickers(spec)}), std ${sd.toFixed(1)}`);
  }
  const custom = async (a, b, c) => {
    await page.fill('#dim-a', String(a));
    await page.fill('#dim-b', String(b));
    await page.fill('#dim-c', String(c));
    await page.click('#build-custom');
  };
  await custom(2, 3, 5);
  const got = Number(await page.getAttribute('#viewport', 'data-stickers'));
  const sd = await shot('2.2-custom-2x3x5');
  check(got === 62 && sd > 8, `custom 2x3x5: ${got} stickers (want 62), std ${sd.toFixed(1)}`);
  await custom(0, 3, 3);
  const err = (await page.textContent('#shape-error')).trim();
  const kept = await page.getAttribute('#viewport', 'data-spec');
  check(err.length > 0 && kept === 'cuboid-2x3x5', `bad input 0x3x3 shows error ("${err}") and keeps ${kept}`);
}

if (phases.includes('2.3')) {
  console.log('--- 2.3 turning and scrambling');
  await page.click('button.chip[data-spec="cube-3"]');
  await page.locator('#viewport > canvas').click({ position: { x: 5, y: 5 } }); // focus page, empty corner
  for (let i = 0; i < 6; i++) {
    await page.keyboard.press('r');
    await page.keyboard.press('u');
    await page.keyboard.press('Shift+R');
    await page.keyboard.press('Shift+U');
  }
  await page.evaluate(() => window.__app.whenIdle());
  const s = await page.evaluate(() => ({ solved: window.__app.isSolved(), match: window.__app.meshMatchesState() }));
  check(s.solved, 'sexy-move identity');
  await page.keyboard.press('r');
  await page.keyboard.press('f');
  await page.keyboard.press('2');
  await page.keyboard.press('d');
  await page.evaluate(() => window.__app.whenIdle());
  const mid = await page.evaluate(() => ({ solved: window.__app.isSolved(), match: window.__app.meshMatchesState() }));
  check(!mid.solved && mid.match, 'keys R F 2D turn the puzzle (unsolved, meshes match)');
  await shot('2.3-turned');
  await page.click('#scramble');
  const sc = await page.evaluate(() => ({ solved: window.__app.isSolved(), match: window.__app.meshMatchesState() }));
  check(!sc.solved, 'scramble');
  await shot('2.3-scrambled');
  await page.click('#reset');
  check(await page.evaluate(() => window.__app.isSolved()), 'reset solves');

  // Drag a sticker: front face, center column, drag upward should turn an x-axis layer.
  const before = await page.evaluate(() => Array.from(window.__app.state).join(','));
  const pt = await page.evaluate(() => {
    const { view, puzzle } = window.__app;
    const s = puzzle.stickers.find((st) => st.normal[2] > 0.9 && Math.abs(st.center[0] - 1) < 0.1 && Math.abs(st.center[1]) < 0.1);
    const v = new view.camera.position.constructor(...s.center).project(view.camera);
    const r = view.canvas.getBoundingClientRect();
    return { x: r.left + ((v.x + 1) / 2) * r.width, y: r.top + ((1 - v.y) / 2) * r.height };
  });
  await page.mouse.move(pt.x, pt.y);
  await page.mouse.down();
  await page.mouse.move(pt.x, pt.y - 20, { steps: 4 });
  await page.mouse.move(pt.x, pt.y - 60, { steps: 4 });
  await page.mouse.up();
  await page.evaluate(() => window.__app.whenIdle());
  const drag = await page.evaluate(() => ({
    state: Array.from(window.__app.state).join(','),
    match: window.__app.meshMatchesState(),
  }));
  check(drag.state !== before && drag.match, 'drag on a sticker turns a layer');
  await shot('2.3-dragged');

  // Every family turns: queue each grip forward, then undo in reverse, ending solved.
  for (const spec of ['pyraminx', 'skewb', 'megaminx', 'cuboid-2x3x5', 'cube-5']) {
    await page.evaluate((s) => window.__app.setShape(s), spec);
    const ok = await page.evaluate(async () => {
      const a = window.__app;
      a.animator.speed = 8;
      // All but the last grip (all of them together can be a whole-puzzle rotation).
      const g = a.puzzle.grips.slice(0, -1);
      a.queue(g.map((x) => ({ grip: x.index, amount: 1 })));
      await a.whenIdle();
      const turned = a.state.some((v, i) => v !== i) && a.meshMatchesState();
      a.queue(g.map((x) => ({ grip: x.index, amount: x.order - 1 })).reverse());
      await a.whenIdle();
      a.animator.speed = 1;
      return turned && a.isSolved() && a.meshMatchesState();
    });
    check(ok, `${spec}: every grip turns and undoes`);
  }

  // Mid-turn frame: pieces rotate as solid blocks.
  await page.click('button.chip[data-spec="megaminx"]');
  await page.evaluate(() => {
    const a = window.__app;
    a.animator.speed = 0.25;
    a.queue([{ grip: a.puzzle.gripByName.get('F'), amount: 1 }]);
  });
  await page.waitForTimeout(450);
  await shot('2.3-midturn');
  await page.evaluate(() => window.__app.animator.finish());
  await page.evaluate(() => (window.__app.animator.speed = 1));
  check(s.match && mid.match && sc.match && drag.match, 'mesh/state match');
}

if (phases.includes('2.3')) {
  // Pointing at a sticker marks it, on every kind of puzzle.
  for (const spec of ['cube-3', 'pyraminx', 'skewb', 'megaminx', 'cuboid-2x3x5']) {
    await page.evaluate((s) => window.__app.setShape(s), spec);
    const box = await page.locator('#viewport > canvas').boundingBox();
    await page.mouse.move(box.x + 3, box.y + box.height / 2);
    const marks = () =>
      page.evaluate(() => window.__app.view.current.root.children.at(-1) && window.__app.view.current.root.children.filter((c) => c.type === 'Group' && !c.name).reduce((n, g) => n + g.children.length, 0));
    let most = 0;
    // A few spots around the middle: one dead centre can fall on a gap or a corner.
    for (const [dx, dy] of [[0, 0], [40, 30], [-40, 30], [30, -40]]) {
      await page.mouse.move(box.x + box.width / 2 + dx, box.y + box.height / 2 + dy);
      most = Math.max(most, await marks());
    }
    await page.mouse.move(box.x - 20, box.y + box.height / 2);
    const gone = await marks();
    check(most > 0 && gone === 0, `${spec}: hover marks the sticker (${most} marks, ${gone} after leaving)`);
  }
}

check(consoleErrors.length === 0, `console errors: ${consoleErrors.length}${consoleErrors.length ? ' ' + consoleErrors.join(' | ') : ''}`);
if (phases.includes('5')) {
  // Stage 5: solve + playback. SHAPES and MODES can be narrowed with env vars.
  console.log('--- 5 solve + playback');
  const shapes = (process.env.SHAPES ?? 'cube-3,cube-5,pyraminx,megaminx,cuboid-2x3x4').split(',');
  const modes = (process.env.MODES ?? 'human,fewest').split(',');
  for (const mode of modes) {
    for (const spec of shapes) {
      await page.evaluate((s) => window.__app.setShape(s), spec);
      await page.click('#scramble');
      await page.click(`#mode-${mode}`);
      // Instant: tick the live box off so the solve jumps to the end.
      if (await page.isChecked('#solve-live')) await page.click('#solve-live');
      await page.click('#solve');
      const res = await page
        .waitForFunction(() => {
          const a = window.__app;
          const err = document.querySelector('#solve-error').textContent;
          if (err) return { err };
          if (a.playback && !a.solvePanel.el.querySelector('#solve').dataset.busy && a.playback.done) return { ok: true };
          return null;
        }, null, { timeout: 120000 })
        .then((h) => h.jsonValue())
        .catch((e) => ({ err: String(e).slice(0, 200) }));
      if (res.err) {
        check(false, `${mode} ${spec}: ${res.err}`);
        continue;
      }
      const info = await page.evaluate(() => {
        const a = window.__app;
        return {
          solved: a.isSolved(),
          listed: document.querySelectorAll('#move-list .mv').length,
          moves: a.lastSolve.moves.length,
          stages: document.querySelectorAll('#move-list .stage-title').length,
          mesh: a.meshMatchesState(),
          note: a.lastSolve.note ?? '',
          shownNote: document.querySelector('#solve-note')?.textContent ?? '',
        };
      });
      check(info.solved && info.mesh && info.listed === info.moves && info.stages >= 1 && info.note === info.shownNote,
        `${mode} ${spec}: solved=${info.solved} moves=${info.moves} listed=${info.listed} stages=${info.stages}`);
    }
  }
  // Live playback with transport: 3x3, fast speed, pause, step back 3, resume.
  const live = modes.includes('human') ? 'human' : modes[0];
  await page.evaluate(() => window.__app.setShape('cube-3'));
  await page.click('#scramble');
  await page.click(`#mode-${live}`);
  if (!(await page.isChecked('#solve-live'))) await page.click('#solve-live');
  await page.evaluate(() => {
    const el = document.querySelector('#speed');
    el.value = '8'; // 12x
    el.dispatchEvent(new Event('input'));
  });
  await page.click('#solve');
  await page.waitForFunction(() => window.__app.playback && window.__app.playback.index >= 6, null, { timeout: 60000 });
  await page.click('#pb-play'); // pause
  const paused = await page.evaluate(() => window.__app.playback.index);
  for (let k = 0; k < 3; k++) {
    await page.click('#pb-back');
    await page.waitForFunction(() => !window.__app.busy);
  }
  const afterBack = await page.evaluate(() => ({ i: window.__app.playback.index, mesh: window.__app.meshMatchesState() }));
  check(afterBack.i === paused - 3 && afterBack.mesh, `pause at ${paused}, back 3 -> ${afterBack.i}, mesh/state match`);
  await shot('5-live-paused');
  await page.click('#pb-play');
  await page.waitForFunction(() => window.__app.playback.done && !window.__app.playback.playing, null, { timeout: 120000 });
  const fin = await page.evaluate(() => ({ solved: window.__app.isSolved(), text: document.querySelector('#stage-now').textContent }));
  check(fin.solved && fin.text === 'Solved!', `live playback finished solved (${fin.text})`);
  // Rapid step clicks add up (5 forward, 3 back) at 1x.
  await page.evaluate(() => {
    const el = document.querySelector('#speed');
    el.value = '2'; // 1x
    el.dispatchEvent(new Event('input'));
  });
  await page.click('#pb-start');
  for (let k = 0; k < 5; k++) await page.click('#pb-fwd', { delay: 0 });
  await page.waitForFunction(() => !window.__app.busy && !window.__app.playback.playing, null, { timeout: 20000 });
  await page.waitForTimeout(300);
  const fwd5 = await page.evaluate(() => window.__app.playback.index);
  for (let k = 0; k < 3; k++) await page.click('#pb-back', { delay: 0 });
  await page.waitForTimeout(300);
  await page.waitForFunction(() => !window.__app.busy, null, { timeout: 20000 });
  const back3 = await page.evaluate(() => ({ i: window.__app.playback.index, mesh: window.__app.meshMatchesState(), status: document.querySelector('#status').textContent }));
  check(fwd5 === 5 && back3.i === 2 && back3.mesh, `rapid clicks: 5 forward -> ${fwd5}, 3 back -> ${back3.i}`);
  check(back3.status.includes('move 2 of'), `status during playback: "${back3.status}"`);
  // 40x on Megaminx human solve should take well under 15 s.
  await page.evaluate(() => window.__app.setShape('megaminx'));
  await page.click('#scramble');
  await page.click('#mode-human');
  await page.evaluate(() => {
    const el = document.querySelector('#speed');
    el.value = '10'; // 40x
    el.dispatchEvent(new Event('input'));
  });
  await page.click('#solve');
  await page.waitForFunction(() => window.__app.playback && window.__app.playback.playing, null, { timeout: 60000 });
  const t0 = Date.now();
  await page.waitForFunction(() => window.__app.playback.done && !window.__app.playback.playing, null, { timeout: 120000 });
  const secs = (Date.now() - t0) / 1000;
  const megaN = await page.evaluate(() => window.__app.playback.moves.length);
  const megaOk = await page.evaluate(() => window.__app.isSolved() && window.__app.meshMatchesState());
  check(megaOk && secs < 15, `megaminx ${megaN} moves at 40x in ${secs.toFixed(1)} s, solved`);
  await page.evaluate(() => window.__app.setShape('cube-3'));
  await page.click('#scramble');
  await page.click('#solve');
  await page.waitForFunction(() => window.__app.playback, null, { timeout: 60000 });
  // Turning by hand drops the solution.
  await page.click('#pb-start');
  await page.keyboard.press('r');
  await page.waitForFunction(() => !window.__app.busy);
  const dropped = await page.evaluate(() => window.__app.playback === null && document.querySelector('#solve-stale').textContent.length > 0);
  check(dropped, 'hand turn drops the solution');
  // Dragging the slider through Instant and back mid-solve, then letting go on Instant.
  await page.evaluate(() => window.__app.setShape('cube-30'));
  await page.click('#scramble');
  await page.click('#mode-fewest');
  await page.click('#solve');
  await page.waitForFunction(() => window.__app.playback?.playing, null, { timeout: 60000 });
  const slide = (v, ev) =>
    page.evaluate(([v, ev]) => {
      const el = document.querySelector('#speed');
      el.value = v === 'max' ? el.max : v;
      el.dispatchEvent(new Event(ev));
    }, [v, ev]);
  await slide('max', 'input');
  await slide('2', 'input');
  await slide('2', 'change');
  await page.waitForTimeout(300);
  check(await page.evaluate(() => window.__app.playback.playing && !window.__app.playback.done), 'dragging past Instant and back keeps playing');
  const t1 = Date.now();
  await slide('max', 'input');
  await slide('max', 'change');
  await page.waitForFunction(() => window.__app.playback.done && window.__app.isSolved(), null, { timeout: 30000 });
  check(Date.now() - t1 < 5000, `Instant during playback jumps to solved in ${Date.now() - t1} ms`);
  await slide('2', 'input');
  await page.click('#pb-start');
  await page.click('#pb-play');
  await page.waitForTimeout(600);
  check(await page.evaluate(() => window.__app.playback.playing && window.__app.playback.index > 0), 'slider moved back: replay animates');
  // A "watch it all in" preset on a huge solve must not carry over to the next one.
  await page.evaluate(() => window.__app.setShape('cube-30'));
  await page.click('#scramble');
  await page.click('#mode-fewest');
  await page.click('#solve');
  const slider = await page.textContent('#speed-out');
  await page.click('.finish button:has-text("30 s")', { timeout: 60000 });
  await page.evaluate(() => window.__app.setShape('cube-3'));
  await page.click('#scramble');
  await page.click('#solve');
  await page.waitForFunction(() => window.__app.playback, null, { timeout: 60000 });
  await page.waitForTimeout(500);
  const next = await page.evaluate(() => ({ i: window.__app.playback.index, speed: document.querySelector('#speed-out').textContent }));
  check(next.speed === slider, `after a preset, the next solve is back at the slider's ${slider} (got ${next.speed})`);
}

if (phases.includes('6.2')) {
  // Stage 6.2: 10x10 render cost and solve progress.
  console.log('--- 6.2 big puzzles');
  await page.evaluate((s) => window.__app.setShape(s), process.env.ORBIT_SHAPE ?? 'cube-10');
  await page.waitForTimeout(500);
  const box = await page.locator('#viewport').boundingBox();
  await page.mouse.move(box.x + 30, box.y + 30);
  await page.mouse.down();
  const frames = page.evaluate(() => new Promise((r) => {
    const ts = [];
    const f = (t) => { ts.push(t); if (ts.length < 90) requestAnimationFrame(f); else r(ts); };
    requestAnimationFrame(f);
  }));
  for (let k = 0; k < 60; k++) await page.mouse.move(box.x + 30 + k * 6, box.y + 30 + k * 2);
  await page.mouse.up();
  const ts = await frames;
  const d = ts.slice(1).map((t, i) => t - ts[i]).sort((a, b) => a - b);
  const median = d[Math.floor(d.length / 2)];
  check(median < 25, `${process.env.ORBIT_SHAPE ?? 'cube-10'} orbit median frame ${median.toFixed(1)} ms`);
  if (process.env.ORBIT_ONLY) { await browser.close(); server.close(); process.exit(0); }
  await page.click('#scramble');
  await page.click('#mode-human');
  if (await page.isChecked('#solve-live')) await page.click('#solve-live');
  await page.evaluate(() => {
    window.__progress = [];
    const el = document.querySelector('#solve-progress');
    new MutationObserver(() => window.__progress.push(el.textContent)).observe(el, { childList: true, characterData: true, subtree: true });
  });
  await page.click('#solve');
  // The page must stay responsive while the worker solves.
  await page.waitForTimeout(1500);
  const responsive = await page.evaluate(() => new Promise((r) => { const t = performance.now(); requestAnimationFrame(() => r(performance.now() - t)); }));
  await page.waitForFunction(() => window.__app.playback?.done, null, { timeout: 180000 });
  const prog = await page.evaluate(() => window.__progress.filter((t) => /%/.test(t)));
  check(prog.length > 0, `progress updates during 10×10 solve: ${prog.length} (e.g. "${prog[Math.floor(prog.length / 2)] ?? ''}")`);
  check(responsive < 100, `UI frame while solving: ${responsive.toFixed(0)} ms`);
  check(await page.evaluate(() => window.__app.isSolved()), '10×10 solved');
}

await browser.close();
server.close();
console.log(failures ? `${failures} check(s) failed` : 'all checks passed');
process.exit(failures ? 1 : 0);
