// Solve controls: mode toggle, Solve/Cancel with progress, live-playback option, speed, result summary
// and move list (`el`, for the right-hand panel), plus the playback bar (`bar`, overlaid on the 3D view).
// Owned by Stage 5 (plan/stage5.md); UI rework 2026-12-19. Purely presentational; main.ts wires it up.
import type { Move, Puzzle } from '../engine';
import { formatMove, formatMoves } from '../engine';
import type { SolveMode, SolveResult } from '../solver/types';
import { SPEEDS, speedLabel } from '../view/playback';
import { h, icon, type IconName } from './dom';

export interface SolvePanelHandlers {
  solve(mode: SolveMode): void;
  cancel(): void;
  togglePlay(): void;
  stepBack(): void;
  stepForward(): void;
  seek(index: number): void;
  setSpeed(speed: number): void;
  setLive(live: boolean): void;
}

export interface SolvePanel {
  readonly el: HTMLElement;
  /** Playback bar for the 3D view (hidden until there is a solution). */
  readonly bar: HTMLElement;
  readonly mode: SolveMode;
  readonly live: boolean;
  readonly speed: number;
  /** Solver running: show progress and a Cancel button. `fraction` (0..1) fills the progress bar. */
  setBusy(busy: boolean, note?: string, fraction?: number): void;
  setError(text: string): void;
  /** Show a new solution (or clear with null). */
  setResult(puzzle: Puzzle | null, result: SolveResult | null): void;
  /** Update the transport and highlight for the current playback position. */
  setPosition(index: number, playing: boolean, stageLabel: string | undefined): void;
  /** Note shown under the move list when the solution no longer applies. */
  setStale(text: string): void;
}

/** Above this many moves the bar offers "finish in" presets and a time-left readout. */
const LONG_SOLUTION = 2000;
/** More stages than this are listed in a drop-down instead of one button each. */
const MAX_CHAPTERS = 8;
/** Animation time of one turn at speed 1 (Animator's base), in seconds. */
const TURN_SECONDS = 0.22;

function fmtDuration(s: number): string {
  if (s < 90) return `${Math.max(1, Math.round(s))} s`;
  if (s < 5400) return `${Math.round(s / 60)} min`;
  return `${(s / 3600).toFixed(1)} h`;
}

const DEFAULT_SPEED_INDEX = SPEEDS.indexOf(1);
/** Solutions up to this long list every move; longer ones show a window of WINDOW moves around the position. */
const EAGER_MOVES = 3000;
const WINDOW = 600;

function fmtMs(ms: number): string {
  if (ms < 1) return '<1 ms';
  if (ms < 1000) return `${Math.round(ms)} ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)} s`;
  return `${Math.floor(ms / 60_000)}m ${Math.round((ms % 60_000) / 1000)}s`;
}

const FACE_WORDS: Record<string, string> = { R: 'right', L: 'left', U: 'top', D: 'bottom', F: 'front', B: 'back' };

/** "25L — layer 25 from the left, clockwise" for cubes and cuboids; just the notation otherwise. */
export function describeMove(puzzle: Puzzle, move: Move): string {
  const text = formatMove(puzzle, move);
  const g = puzzle.grips[move.grip];
  const m = /^(\d*)([RLUDFB])$/.exec(g.name);
  if (!puzzle.def.dims || !m) return text;
  const layer = m[1] ? `layer ${m[1]} from the ${FACE_WORDS[m[2]]}` : `${FACE_WORDS[m[2]]} face`;
  const turn = move.amount * 2 === g.order ? 'half turn' : move.amount * 2 < g.order ? 'clockwise' : 'counter-clockwise';
  return `${text} · ${layer}, ${turn}`;
}

export function createSolvePanel(handlers: SolvePanelHandlers): SolvePanel {
  let mode: SolveMode = 'fewest';
  let live = true;
  let speed = SPEEDS[DEFAULT_SPEED_INDEX];
  /** The slider's setting. A "watch it all in" preset overrides it for the current solution only. */
  let chosenSpeed = speed;
  let total = 0;
  let moveEls: HTMLElement[] = [];
  let lastIndex = -1;
  let playingNow = false;
  let current: { puzzle: Puzzle; result: SolveResult } | null = null;
  let stages: { label: string; start: number; end: number }[] = [];
  /** Moves [winStart, winEnd) are in the DOM. */
  let winStart = 0;
  let winEnd = 0;

  const el = h('div', { className: 'solve' });

  // ---- mode
  const modeRow = h('div', { className: 'seg', role: 'radiogroup', ariaLabel: 'Solving method' });
  const modeBtns = new Map<SolveMode, HTMLButtonElement>();
  const modeHint = h('div', { className: 'muted small mode-hint' });
  const HINTS: Record<SolveMode, string> = {
    fewest: 'Shortest solution the computer can find. Proven optimal where marked.',
    human: 'Solves in the stages a person would use, each one labeled.',
  };
  for (const [m, label] of [
    ['fewest', 'Fewest moves'],
    ['human', 'Human method'],
  ] as [SolveMode, string][]) {
    const b = h('button', { type: 'button', textContent: label, title: HINTS[m], id: `mode-${m}` });
    b.setAttribute('role', 'radio');
    b.addEventListener('click', () => {
      mode = m;
      syncMode();
    });
    modeBtns.set(m, b);
    modeRow.append(b);
  }
  const syncMode = () => {
    for (const [m, b] of modeBtns) {
      b.classList.toggle('active', m === mode);
      b.setAttribute('aria-checked', String(m === mode));
    }
    modeHint.textContent = HINTS[mode];
  };
  syncMode();

  // ---- solve button + progress
  const solveBtn = h('button', { type: 'button', className: 'primary wide', id: 'solve' });
  const solveLabel = h('span', { textContent: 'Solve' });
  solveBtn.append(icon('bolt'), solveLabel);
  solveBtn.addEventListener('click', () => (solveBtn.dataset.busy ? handlers.cancel() : handlers.solve(mode)));
  const progressFill = h('div', { className: 'progress-fill' });
  const progressBar = h('div', { className: 'progress', hidden: true }, progressFill);
  const progress = h('div', { className: 'muted small', id: 'solve-progress' });
  const error = h('div', { className: 'error', id: 'solve-error', role: 'alert' });

  // ---- live + speed
  const liveBox = h('input', { type: 'checkbox', checked: true, id: 'solve-live' });
  liveBox.addEventListener('change', () => {
    live = liveBox.checked;
    handlers.setLive(live);
  });
  const liveRow = h('label', { className: 'check' }, liveBox, h('span', {}, 'Animate the solution once found'));

  const speedOut = h('output', { id: 'speed-out', textContent: speedLabel(speed) });
  const speedInput = h('input', {
    type: 'range',
    min: '0',
    max: String(SPEEDS.length - 1),
    step: '1',
    value: String(DEFAULT_SPEED_INDEX),
    id: 'speed',
    ariaLabel: 'Playback speed',
  });
  speedInput.addEventListener('input', () => {
    speed = chosenSpeed = SPEEDS[Number(speedInput.value)];
    speedOut.textContent = speedLabel(speed);
    // Instant jumps to the end, so it waits until the slider is let go: dragging past the far
    // end and back again must not finish the solve.
    if (Number.isFinite(speed)) handlers.setSpeed(speed);
  });
  speedInput.addEventListener('change', () => {
    if (!Number.isFinite(speed)) handlers.setSpeed(speed);
  });
  const speedRow = h('div', { className: 'speed-row' }, h('span', { className: 'muted' }, 'Speed'), speedInput, speedOut);

  // ---- result
  const result = h('div', { className: 'result', id: 'solve-result', hidden: true });
  const stats = h('div', { className: 'stats', id: 'solve-summary' });
  const noteBox = h('div', { className: 'note', id: 'solve-note', hidden: true });
  const copyBtn = h('button', { type: 'button', className: 'ghost small-btn', id: 'copy-moves', title: 'Copy the solution as text' });
  copyBtn.append(icon('copy'), h('span', { textContent: 'Copy' }));
  copyBtn.addEventListener('click', async () => {
    if (!current) return;
    const text = formatMoves(current.puzzle, current.result.moves);
    try {
      await navigator.clipboard.writeText(text);
      (copyBtn.lastChild as HTMLElement).textContent = 'Copied';
    } catch {
      (copyBtn.lastChild as HTMLElement).textContent = 'Copy failed';
    }
    setTimeout(() => ((copyBtn.lastChild as HTMLElement).textContent = 'Copy'), 1500);
  });
  const listHead = h('div', { className: 'list-head' }, h('h3', {}, 'Moves'), copyBtn);
  const list = h('div', { className: 'move-list', id: 'move-list' });
  const winLabel = h('span', { className: 'muted small', id: 'move-window' });
  const winPrev = h('button', { type: 'button', className: 'ghost small-btn', textContent: '‹', title: 'Show earlier moves' });
  const winNext = h('button', { type: 'button', className: 'ghost small-btn', textContent: '›', title: 'Show later moves' });
  winPrev.addEventListener('click', () => renderWindow(Math.max(0, winStart - WINDOW)));
  winNext.addEventListener('click', () => renderWindow(Math.min(Math.max(0, total - WINDOW), winEnd)));
  const winNav = h('div', { className: 'win-nav', hidden: true }, winPrev, winLabel, winNext);
  const stale = h('div', { className: 'stale', id: 'solve-stale' });
  result.append(stats, noteBox, stale, listHead, winNav, list);

  el.append(modeRow, modeHint, solveBtn, progressBar, progress, error, h('div', { className: 'divider' }), liveRow, speedRow, result);

  // ---- playback bar (on the 3D view)
  const btn = (id: string, name: IconName, title: string, fn: () => void) => {
    const b = h('button', { type: 'button', id, title, ariaLabel: title, className: 'tbtn' });
    b.append(icon(name));
    b.addEventListener('click', fn);
    return b;
  };
  const startBtn = btn('pb-start', 'start', 'Back to the scramble (Home)', () => handlers.seek(0));
  const backBtn = btn('pb-back', 'back', 'Step back one move (←)', () => handlers.stepBack());
  const playBtn = btn('pb-play', 'play', 'Play (Space)', () => handlers.togglePlay());
  playBtn.classList.add('play');
  const fwdBtn = btn('pb-fwd', 'fwd', 'Step forward one move (→)', () => handlers.stepForward());
  const endBtn = btn('pb-end', 'end', 'Jump to solved (End)', () => handlers.seek(total));
  const stageNow = h('div', { className: 'stage-now', id: 'stage-now' });
  const counter = h('div', { className: 'counter', id: 'pb-counter' });
  const scrub = h('input', { type: 'range', min: '0', max: '0', step: '1', value: '0', id: 'pb-scrub', ariaLabel: 'Playback position' });
  scrub.addEventListener('input', () => handlers.seek(Number(scrub.value)));
  // Stages as clickable chapters, and (for long solutions) "watch the whole thing in …" presets.
  const chapters = h('div', { className: 'chapters', id: 'chapters' });
  let chapterEls: { el: HTMLElement; start: number; end: number }[] = [];
  const jump = h('select', { className: 'jump', id: 'stage-jump', ariaLabel: 'Jump to a stage', hidden: true });
  jump.addEventListener('change', () => handlers.seek(Number(jump.value)));
  const moveNow = h('div', { className: 'move-now muted small', id: 'move-now' });
  const finish = h('div', { className: 'finish', hidden: true }, h('span', { className: 'muted small' }, 'Watch it all in'));
  const finishBtns: HTMLButtonElement[] = [];
  for (const [secs, label] of [
    [600, '10 min'],
    [180, '3 min'],
    [60, '1 min'],
    [30, '30 s'],
  ] as [number, string][]) {
    const b = h('button', { type: 'button', className: 'ghost small-btn', textContent: label });
    b.addEventListener('click', () => {
      speed = Math.max(0.25, (total * TURN_SECONDS) / secs);
      speedOut.textContent = `${Math.round(speed)}×`;
      let nearest = 0;
      SPEEDS.forEach((s, i) => Number.isFinite(s) && Math.abs(s - speed) < Math.abs(SPEEDS[nearest] - speed) && (nearest = i));
      speedInput.value = String(nearest);
      handlers.setSpeed(speed);
      finishBtns.forEach((o) => o.classList.toggle('active', o === b));
      if (!playingNow) handlers.togglePlay();
    });
    finishBtns.push(b);
    finish.append(b);
  }
  speedInput.addEventListener('input', () => finishBtns.forEach((o) => o.classList.remove('active')));
  /** Recent positions, to measure the real rate over the last few seconds. */
  let samples: { index: number; t: number }[] = [];
  let sampleSpeed = 0;
  function timeLeft(index: number): string {
    if (total <= LONG_SOLUTION || index >= total || !Number.isFinite(speed)) return '';
    const now = performance.now();
    if (!playingNow || speed !== sampleSpeed || index < (samples.at(-1)?.index ?? 0)) samples = [];
    sampleSpeed = speed;
    if (playingNow && now - (samples.at(-1)?.t ?? 0) > 250) samples.push({ index, t: now });
    while (samples.length > 2 && now - samples[0].t > 4000) samples.shift();
    let rate = speed / TURN_SECONDS;
    const first = samples[0];
    if (first && now - first.t > 1500) rate = Math.max(0.1, ((index - first.index) * 1000) / (now - first.t));
    return ` · ${fmtDuration((total - index) / rate)} ${playingNow ? 'left' : 'to watch'}`;
  }

  const bar = h(
    'div',
    { className: 'playbar', id: 'playbar', hidden: true },
    h('div', { className: 'playbar-top' }, stageNow, counter),
    moveNow,
    chapters,
    jump,
    scrub,
    finish,
    h('div', { className: 'transport' }, startBtn, backBtn, playBtn, fwdBtn, endBtn),
  );

  // ---- keyboard: Space / arrows / Home / End drive playback when a solution is shown.
  window.addEventListener('keydown', (e) => {
    if (!current || e.ctrlKey || e.metaKey || e.altKey) return;
    const t = e.target as HTMLElement | null;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
    const act: Record<string, () => void> = {
      Space: () => handlers.togglePlay(),
      ArrowLeft: () => handlers.stepBack(),
      ArrowRight: () => handlers.stepForward(),
      Home: () => handlers.seek(0),
      End: () => handlers.seek(total),
    };
    const fn = act[e.code];
    if (!fn) return;
    e.preventDefault();
    if (t && t.tagName === 'BUTTON') t.blur(); // keep Space from also clicking the focused button
    fn();
  });

  function setPlayIcon(name: IconName, label: string) {
    if (playBtn.dataset.icon === name) return;
    playBtn.dataset.icon = name;
    playBtn.replaceChildren(icon(name));
    playBtn.title = playBtn.ariaLabel = `${label} (Space)`;
  }

  /** Put moves [start, start + WINDOW) (or all of them for short solutions) in the list, grouped by stage. */
  function renderWindow(start: number) {
    if (!current) return;
    const { puzzle, result: r } = current;
    const windowed = total > EAGER_MOVES;
    winStart = windowed ? Math.max(0, Math.min(start, total - WINDOW)) : 0;
    winEnd = windowed ? Math.min(total, winStart + WINDOW) : total;
    winNav.hidden = !windowed;
    if (windowed) {
      winLabel.textContent = `Moves ${(winStart + 1).toLocaleString()}–${winEnd.toLocaleString()} of ${total.toLocaleString()}`;
      winPrev.disabled = winStart === 0;
      winNext.disabled = winEnd >= total;
    }
    moveEls = [];
    const frag = document.createDocumentFragment();
    for (const st of stages) {
      const a = Math.max(st.start, winStart);
      const b = Math.min(st.end, winEnd);
      if (a >= b) continue;
      const group = h('div', { className: 'stage' });
      const count = (st.end - st.start).toLocaleString();
      group.append(h('div', { className: 'stage-title' }, h('span', {}, a > st.start ? `${st.label} (cont.)` : st.label), h('span', { className: 'muted' }, count)));
      const moves = h('div', { className: 'moves' });
      for (let i = a; i < b; i++) {
        const m: Move = r.moves[i];
        const btn = h('button', { type: 'button', className: 'mv', textContent: formatMove(puzzle, m) });
        btn.title = `Move ${i + 1}: jump here`;
        btn.dataset.i = String(i + 1);
        if (i < lastIndex) btn.classList.add('done');
        if (i === lastIndex) btn.classList.add('current');
        moveEls[i] = btn;
        moves.append(btn);
      }
      group.append(moves);
      frag.append(group);
    }
    list.replaceChildren(frag);
  }

  list.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('.mv');
    if (b?.dataset.i) handlers.seek(Number(b.dataset.i));
  });

  return {
    el,
    bar,
    get mode() {
      return mode;
    },
    get live() {
      return live;
    },
    get speed() {
      return speed;
    },
    setBusy(busy, note, fraction) {
      solveLabel.textContent = busy ? 'Cancel' : 'Solve';
      solveBtn.classList.toggle('primary', !busy);
      solveBtn.classList.toggle('busy', busy);
      if (busy) solveBtn.dataset.busy = '1';
      else delete solveBtn.dataset.busy;
      progress.textContent = busy ? (note ?? 'Thinking…') : '';
      progressBar.hidden = !busy;
      progressBar.classList.toggle('indeterminate', busy && fraction === undefined);
      progressFill.style.width = fraction === undefined ? '' : `${Math.round(Math.max(0, Math.min(1, fraction)) * 100)}%`;
      if (busy) error.textContent = '';
    },
    setError(text) {
      error.textContent = text;
    },
    setResult(puzzle, r) {
      // A preset sized for a 180,000-move solve would flash through the next, short one.
      if (speed !== chosenSpeed) {
        speed = chosenSpeed;
        speedInput.value = String(SPEEDS.indexOf(speed));
        speedOut.textContent = speedLabel(speed);
        finishBtns.forEach((o) => o.classList.remove('active'));
        handlers.setSpeed(speed);
      }
      stale.textContent = '';
      stale.hidden = true;
      lastIndex = -1;
      list.replaceChildren();
      moveEls = [];
      stages = [];
      winNav.hidden = true;
      if (!puzzle || !r) {
        current = null;
        result.hidden = true;
        bar.hidden = true;
        total = 0;
        return;
      }
      current = { puzzle, result: r };
      result.hidden = false;
      bar.hidden = false;
      total = r.moves.length;
      scrub.max = String(total);
      samples = [];
      finish.hidden = total <= LONG_SOLUTION;
      finishBtns.forEach((o) => o.classList.remove('active'));
      const method = r.mode === 'human' ? 'Human method' : 'Fewest moves';
      const stat = (value: string, label: string) => h('div', { className: 'stat' }, h('b', {}, value), h('span', {}, label));
      stats.replaceChildren(
        stat(total.toLocaleString(), total === 1 ? 'move' : 'moves'),
        stat(fmtMs(r.ms), 'to find'),
        h(
          'div',
          { className: 'stat' },
          r.optimal
            ? h('span', { className: 'badge', title: 'Proven shortest possible' }, 'Optimal')
            : r.mode === 'fewest'
              ? h('span', { className: 'badge dim', title: 'Short, but not proven shortest' }, 'Best found')
              : h('span', { className: 'badge dim' }, 'Stages'),
          h('span', {}, method),
        ),
      );
      noteBox.textContent = r.note ?? '';
      noteBox.hidden = !r.note;
      const nonEmpty = r.stages.filter((st) => st.end > st.start);
      stages = nonEmpty.length ? nonEmpty : [{ label: 'Solution', start: 0, end: total }];
      chapterEls = stages.map((st) => {
        const b = h('button', { type: 'button', className: 'chapter', title: `Jump to the start of ${st.label}` }, h('span', {}, st.label), h('small', {}, (st.end - st.start).toLocaleString()), h('i', {}));
        b.addEventListener('click', () => handlers.seek(st.start));
        return { el: b, start: st.start, end: st.end };
      });
      chapters.replaceChildren(...chapterEls.map((c) => c.el));
      const many = chapterEls.length > MAX_CHAPTERS;
      chapters.hidden = chapterEls.length < 2 || many;
      jump.hidden = !many;
      jump.replaceChildren(
        ...(many ? stages : []).map((st, i) => h('option', { value: String(st.start), textContent: `${i + 1}. ${st.label} (${(st.end - st.start).toLocaleString()})` })),
      );
      if (total === 0) {
        winNav.hidden = true;
        list.append(h('div', { className: 'muted small' }, 'Already solved.'));
      } else renderWindow(0);
    },
    setPosition(index, playing, stageLabel) {
      playingNow = playing;
      if (playing) setPlayIcon('pause', 'Pause');
      else if (index >= total && total > 0) setPlayIcon('replay', 'Replay');
      else setPlayIcon('play', 'Play');
      bar.classList.toggle('playing', playingNow);
      startBtn.disabled = backBtn.disabled = index === 0;
      fwdBtn.disabled = endBtn.disabled = index >= total;
      counter.textContent = `Move ${index.toLocaleString()} of ${total.toLocaleString()}${timeLeft(index)}`;
      const next = current && index < total ? current.result.moves[index] : null;
      moveNow.textContent = next && current ? `Next: ${describeMove(current.puzzle, next)}` : '';
      for (const c of chapterEls) {
        const done = Math.max(0, Math.min(1, (index - c.start) / (c.end - c.start)));
        c.el.classList.toggle('current', index >= c.start && index < c.end);
        (c.el.lastChild as HTMLElement).style.width = `${done * 100}%`;
      }
      const at = chapterEls.find((c) => index >= c.start && index < c.end);
      if (at && !jump.hidden && document.activeElement !== jump) jump.value = String(at.start);
      scrub.value = String(index);
      scrub.style.setProperty('--pct', `${total ? (index / total) * 100 : 0}%`);
      stageNow.textContent = index >= total ? (total ? 'Solved!' : '') : (stageLabel ?? '');
      stageNow.classList.toggle('solved', index >= total && total > 0);
      if (lastIndex === index) return;
      // Long solutions: slide the window so the current move stays listed.
      if (total > EAGER_MOVES && (index < winStart || index >= winEnd)) {
        lastIndex = index;
        renderWindow(index - 50);
      }
      // Only touch the moves between the old and new position.
      const lo = Math.max(0, Math.min(lastIndex, index));
      const hi = Math.min(total - 1, Math.max(lastIndex, index));
      if (lastIndex < 0) moveEls.forEach((b, i) => b && b.classList.toggle('done', i < index));
      else for (let i = lo; i <= hi; i++) moveEls[i]?.classList.toggle('done', i < index);
      if (lastIndex >= 0) moveEls[lastIndex]?.classList.remove('current');
      const cur = moveEls[index];
      cur?.classList.add('current');
      const vis = cur ?? moveEls[Math.min(index, total) - 1];
      if (vis && 'scrollIntoView' in vis) {
        const lr = list.getBoundingClientRect();
        const br = vis.getBoundingClientRect();
        if (br.top < lr.top || br.bottom > lr.bottom) list.scrollTop += br.top - lr.top - lr.height / 2;
      }
      lastIndex = index;
    },
    setStale(text) {
      stale.textContent = text;
      stale.hidden = !text;
      if (text) current = null; // keyboard shortcuts off once the solution no longer applies
      if (text) bar.hidden = true;
    },
  };
}
