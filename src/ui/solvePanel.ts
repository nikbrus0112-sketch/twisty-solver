// Solve controls: mode toggle, Solve/Cancel, live-playback option, speed, transport, move list.
// Owned by Stage 5 (plan/stage5.md). Purely presentational; main.ts wires it to the solver and playback.
import type { Move, Puzzle } from '../engine';
import { formatMove } from '../engine';
import type { SolveMode, SolveResult } from '../solver/types';
import { SPEEDS, speedLabel } from '../view/playback';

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
  readonly mode: SolveMode;
  readonly live: boolean;
  readonly speed: number;
  /** Solver running: show progress and a Cancel button. */
  setBusy(busy: boolean, note?: string): void;
  setError(text: string): void;
  /** Show a new solution (or clear with null). */
  setResult(puzzle: Puzzle | null, result: SolveResult | null): void;
  /** Update the transport and highlight for the current playback position. */
  setPosition(index: number, playing: boolean, stageLabel: string | undefined): void;
  /** Note shown under the move list when the solution no longer applies. */
  setStale(text: string): void;
}

function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Partial<HTMLElementTagNameMap[K]> & { className?: string } = {},
  ...children: (Node | string)[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  Object.assign(el, props);
  el.append(...children);
  return el;
}

const DEFAULT_SPEED_INDEX = SPEEDS.indexOf(1);

export function createSolvePanel(handlers: SolvePanelHandlers): SolvePanel {
  let mode: SolveMode = 'human';
  let live = true;
  let speed = SPEEDS[DEFAULT_SPEED_INDEX];
  let total = 0;
  let moveEls: HTMLElement[] = [];
  let lastIndex = -1;

  const el = h('div', { className: 'solve' });

  // ---- mode
  const modeRow = h('div', { className: 'seg', role: 'radiogroup', ariaLabel: 'Solving method' });
  const modeBtns = new Map<SolveMode, HTMLButtonElement>();
  for (const [m, label, title] of [
    ['human', 'Human method', 'Solves in stages a person would use, each one labeled'],
    ['fewest', 'Fewest moves', 'Shortest solution the computer can find'],
  ] as [SolveMode, string, string][]) {
    const b = h('button', { type: 'button', textContent: label, title, id: `mode-${m}` });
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
  };
  syncMode();

  // ---- live + speed
  const liveBox = h('input', { type: 'checkbox', checked: true, id: 'solve-live' });
  liveBox.addEventListener('change', () => {
    live = liveBox.checked;
    handlers.setLive(live);
  });
  const liveRow = h('label', { className: 'check' }, liveBox, ' Show the solve in real time');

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
    speed = SPEEDS[Number(speedInput.value)];
    speedOut.textContent = speedLabel(speed);
    handlers.setSpeed(speed);
  });
  const speedRow = h('div', { className: 'speed-row' }, h('span', { className: 'muted' }, 'Speed'), speedInput, speedOut);

  // ---- solve button + progress
  const solveBtn = h('button', { type: 'button', className: 'primary wide', id: 'solve', textContent: 'Solve' });
  solveBtn.addEventListener('click', () => (solveBtn.dataset.busy ? handlers.cancel() : handlers.solve(mode)));
  const progress = h('div', { className: 'muted small', id: 'solve-progress' });
  const error = h('div', { className: 'error', id: 'solve-error', role: 'alert' });

  // ---- result
  const result = h('div', { className: 'result', id: 'solve-result', hidden: true });
  const summary = h('div', { className: 'summary', id: 'solve-summary' });
  const stageNow = h('div', { className: 'stage-now', id: 'stage-now' });
  const btn = (id: string, label: string, title: string, fn: () => void) => {
    const b = h('button', { type: 'button', id, textContent: label, title, ariaLabel: title });
    b.addEventListener('click', fn);
    return b;
  };
  const startBtn = btn('pb-start', '|◀◀', 'Back to the scramble', () => handlers.seek(0));
  const backBtn = btn('pb-back', '◀', 'Step back one move', () => handlers.stepBack());
  const playBtn = btn('pb-play', 'Play', 'Play', () => handlers.togglePlay());
  playBtn.classList.add('play');
  const fwdBtn = btn('pb-fwd', '▶', 'Step forward one move', () => handlers.stepForward());
  const endBtn = btn('pb-end', '▶▶|', 'Jump to solved', () => handlers.seek(total));
  const counter = h('div', { className: 'muted small counter', id: 'pb-counter' });
  const transport = h('div', { className: 'transport' }, startBtn, backBtn, playBtn, fwdBtn, endBtn);
  const list = h('div', { className: 'move-list', id: 'move-list' });
  const stale = h('div', { className: 'muted small', id: 'solve-stale' });
  result.append(summary, stageNow, transport, counter, list, stale);

  el.append(modeRow, solveBtn, progress, error, liveRow, speedRow, result);

  return {
    el,
    get mode() {
      return mode;
    },
    get live() {
      return live;
    },
    get speed() {
      return speed;
    },
    setBusy(busy, note) {
      solveBtn.textContent = busy ? 'Cancel' : 'Solve';
      solveBtn.classList.toggle('primary', !busy);
      if (busy) solveBtn.dataset.busy = '1';
      else delete solveBtn.dataset.busy;
      progress.textContent = busy ? (note ?? 'Thinking…') : '';
      if (busy) error.textContent = '';
    },
    setError(text) {
      error.textContent = text;
    },
    setResult(puzzle, r) {
      stale.textContent = '';
      lastIndex = -1;
      if (!puzzle || !r) {
        result.hidden = true;
        list.replaceChildren();
        moveEls = [];
        total = 0;
        return;
      }
      result.hidden = false;
      total = r.moves.length;
      const method = r.mode === 'human' ? 'human method' : 'fewest moves';
      summary.replaceChildren(
        h('b', {}, `${total} move${total === 1 ? '' : 's'}`),
        ` · ${method} · found in ${r.ms < 1000 ? `${Math.round(r.ms)} ms` : `${(r.ms / 1000).toFixed(1)} s`}`,
      );
      if (r.optimal) summary.append(' ', h('span', { className: 'badge', title: 'Proven shortest possible' }, 'Optimal'));
      else if (r.mode === 'fewest') summary.append(' ', h('span', { className: 'badge dim', title: 'Short, but not proven shortest' }, 'Best found'));
      if (r.note) summary.append(h('div', { className: 'muted small', id: 'solve-note' }, r.note));
      list.replaceChildren();
      moveEls = [];
      const nonEmpty = r.stages.filter((st) => st.end > st.start);
      const stages = nonEmpty.length ? nonEmpty : [{ label: 'Solution', start: 0, end: total }];
      if (total === 0) list.append(h('div', { className: 'muted small' }, 'Already solved.'));
      for (const st of stages) {
        const group = h('div', { className: 'stage' });
        group.append(h('div', { className: 'stage-title' }, `${st.label} `, h('span', { className: 'muted' }, `${st.end - st.start}`)));
        const moves = h('div', { className: 'moves' });
        for (let i = st.start; i < st.end; i++) {
          const m: Move = r.moves[i];
          const b = h('button', { type: 'button', className: 'mv', textContent: formatMove(puzzle, m) });
          b.title = `Move ${i + 1}: jump here`;
          b.addEventListener('click', () => handlers.seek(i + 1));
          moveEls[i] = b;
          moves.append(b);
        }
        group.append(moves);
        list.append(group);
      }
    },
    setPosition(index, playing, stageLabel) {
      playBtn.textContent = playing ? 'Pause' : index >= total && total > 0 ? 'Replay' : 'Play';
      playBtn.title = playBtn.ariaLabel = playing ? 'Pause' : index >= total ? 'Replay' : 'Play';
      startBtn.disabled = backBtn.disabled = index === 0;
      fwdBtn.disabled = endBtn.disabled = index >= total;
      counter.textContent = `Move ${index} of ${total}`;
      stageNow.textContent = index >= total ? (total ? 'Solved!' : '') : (stageLabel ?? '');
      stageNow.classList.toggle('solved', index >= total && total > 0);
      if (lastIndex !== index) {
        moveEls.forEach((b, i) => {
          b.classList.toggle('done', i < index);
          b.classList.toggle('current', i === index);
        });
        const cur = moveEls[Math.min(index, moveEls.length - 1)];
        if (cur && 'scrollIntoView' in cur) cur.scrollIntoView({ block: 'nearest' });
        lastIndex = index;
      }
    },
    setStale(text) {
      stale.textContent = text;
    },
  };
}
