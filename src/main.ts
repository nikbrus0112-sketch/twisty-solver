// App entry: wires the engine, the 3D view, input and the side panel.
// Owned by Stage 2 (plan/stage2.md); Stage 5 added solve + playback wiring.
import './ui/styles.css';
import {
  type Move,
  type Puzzle,
  type State,
  applyMoveInPlace,
  applyMoves,
  colors,
  formatMoves,
  isSolved,
  makeShape,
  parseMoves,
  scramble,
  solvedState,
} from './engine';
import { Animator } from './view/animator';
import { attachInput } from './view/input';
import { createRenderer } from './view/renderer';
import { createPanel } from './ui/panel';
import { createSolvePanel } from './ui/solvePanel';
import { createViewTools } from './ui/viewTools';
import { createSoundControls } from './ui/soundControls';
import { Sound } from './view/sound';
import { createNetView } from './view/netview';
import { Playback, type PlaybackDriver } from './view/playback';
import { SolverClient, type SolveJob } from './solver/client';
import type { SolveMode } from './solver/types';

const root = document.querySelector<HTMLElement>('#app')!;
const viewport = document.createElement('div');
viewport.className = 'viewport';
viewport.id = 'viewport';

const app = {
  spec: 'cube-3',
  puzzle: null as unknown as Puzzle,
  state: null as unknown as State,
  /** Turns committed since the last reset/scramble/shape change. */
  moveCount: 0,
  inputEnabled: true,
};

const animator = new Animator();
const sound = new Sound();
/** Was the puzzle solved at the last refresh? The chime plays when it becomes solved. */
let wasSolved = true;
const panel = createPanel(root, {
  pickShape: (spec) => setShape(spec),
  scramble: doScramble,
  reset: doReset,
  playText: (text) => userTurns(parseMoves(app.puzzle, text)),
  turn: (m) => userTurns([m]),
  preview: (grips) => highlight(grips),
});
root.appendChild(viewport);
const view = createRenderer(viewport);
const net = createNetView({ onFaceClick: (face) => view.setView(face) });
const viewTools = createViewTools(view, net.el);

/** Outline layer(s) on the cube and on the flat map. */
function highlight(grips: number[] | null) {
  view.current?.highlightGrips?.(grips);
  net.markLayers(grips);
}

/**
 * Pointing at a sticker marks it and names the layers a drag from it would turn. Big puzzles
 * outline those layers. Smaller cubes and cuboids outline the sticker and lighten the layers;
 * on the other shapes the layers cover most of the puzzle, so only the piece is lightened.
 */
function hoverSticker(position: number | null) {
  const obj = view.current;
  if (position === null || !app.inputEnabled) {
    highlight(null);
    obj?.hoverSticker?.(null);
    viewTools.setReadout('');
    return;
  }
  const { normal, piece } = app.puzzle.stickers[position];
  const grips = app.puzzle.grips.filter(
    (g) => Math.abs(g.normal[0] * normal[0] + g.normal[1] * normal[1] + g.normal[2] * normal[2]) < 0.95 && g.stickers.includes(position),
  );
  if (obj?.hoverSticker) {
    obj.hoverSticker(position, app.puzzle.def.dims ? grips.flatMap((g) => g.stickers) : app.puzzle.pieces[piece].stickers);
  } else highlight(grips.map((g) => g.index));
  const names = grips.map((g) => g.name);
  viewTools.setReadout(names.length ? `Drag to turn ${names.join(' or ')}` : '');
}
/** Set when turns have been committed to the state but not yet painted. */
let colorsDirty = false;
view.onFrame((now) => {
  animator.tick(now);
  if (colorsDirty) view.current!.setColors(app.state);
  colorsDirty = false;
});

let commits = 0;
let commitTmp = new Uint16Array(0);
animator.onCommit = (m) => {
  commits++;
  // playback.index catches up after the commit, so it is still the index of the turn just shown.
  sound.turn(playback ? playback.index / Math.max(1, playback.moves.length - 1) : undefined);
  // In place and only the moved stickers: big cubes commit many turns per frame.
  if (commitTmp.length < app.state.length) commitTmp = new Uint16Array(app.state.length);
  applyMoveInPlace(app.puzzle, app.state, m, commitTmp); // app.state is always our own copy
  if (!playback) app.moveCount++;
  settleTurnWaiters(false);
  const obj = view.current!;
  // Turns too quick to animate: hundreds land per frame and overlap, so recolor once per frame.
  if (playback?.playing && playback.speed > 110 && obj.setColorsAt) colorsDirty = true;
  else if (obj.setColorsAt) obj.setColorsAt(app.state, app.puzzle.grips[m.grip].src);
  else obj.setColors(app.state);
  if (playback?.playing && playback.speed >= 5 && !playback.done) scheduleProgress();
  else refreshStatus();
};

function queue(moves: Move[]) {
  animator.enqueue(moves);
}

/** Turns the person makes by hand: they invalidate any solution being shown. */
function userTurns(moves: Move[]) {
  if (moves.length === 0) return;
  dropSolution('You turned the puzzle, so this solution no longer applies. Press Solve again.');
  queue(moves);
}

// ---- solving and playback (Stage 5) ------------------------------------------------

const solver = new SolverClient();
let solveJob: SolveJob | null = null;
let playback: Playback | null = null;

/** Promises for queued playback turns, resolved when that turn commits (false if cleared). */
let turnWaiters: { at: number; resolve: (ok: boolean) => void }[] = [];
function settleTurnWaiters(all: boolean) {
  if (all) {
    turnWaiters.splice(0).forEach((w) => w.resolve(false));
    return;
  }
  // Added in commit order, so only the front can be due. Scanning the whole list on every turn
  // got slow with hundreds queued.
  let due = 0;
  while (due < turnWaiters.length && commits >= turnWaiters[due].at) due++;
  if (due) turnWaiters.splice(0, due).forEach((w) => w.resolve(true));
}

const driver: PlaybackDriver = {
  animate(move) {
    animator.enqueue(move);
    const at = commits + animator.pending;
    return new Promise<boolean>((resolve) => turnWaiters.push({ at, resolve }));
  },
  stop: () => {
    animator.clear();
    settleTurnWaiters(true);
  },
  show(s) {
    app.state = s.slice() as State;
    view.current!.setColors(s);
    refreshStatus();
  },
  setSpeed(speed) {
    animator.speed = speed;
  },
};

const solvePanel = createSolvePanel({
  solve: (mode) => startSolve(mode),
  cancel: () => cancelSolve(),
  togglePlay: () => {
    if (!playback) return;
    if (playback.playing) playback.pause();
    else void playback.play();
  },
  stepBack: () => void playback?.stepBack(),
  stepForward: () => void playback?.stepForward(),
  seek: (i) => playback?.seek(i),
  setSpeed: (speed) => {
    animator.speed = speed;
    playback?.setSpeed(speed);
  },
  setLive: () => {},
});
animator.speed = solvePanel.speed;
const solveAside = document.createElement('aside');
solveAside.className = 'panel panel-right';
solveAside.append(Object.assign(document.createElement('h2'), { textContent: 'Solve' }), solvePanel.el);
root.appendChild(solveAside);
viewport.append(panel.hud, viewTools.el, viewTools.readout, solvePanel.bar);
// The playback bar floats over the bottom of the view: frame the puzzle in the space above it.
new ResizeObserver(() => {
  const h = solvePanel.bar.offsetHeight;
  view.setBottomInset(h ? h + 16 : 0);
}).observe(solvePanel.bar);
panel.hud.querySelector('.hud-right')!.prepend(createSoundControls(sound));

function cancelSolve() {
  solveJob?.cancel();
  solveJob = null;
  solvePanel.setBusy(false);
}

/** Forget the current solution (and any solve in progress). */
function dropSolution(staleNote?: string) {
  if (solveJob) cancelSolve();
  if (!playback) return;
  playback.detach();
  playback = null;
  animator.steady = false;
  app.inputEnabled = true;
  if (staleNote) {
    solvePanel.setStale(staleNote);
    solvePanel.setPosition(0, false, undefined);
  } else {
    solvePanel.setResult(null, null);
  }
}

async function startSolve(mode: SolveMode) {
  dropSolution();
  solvePanel.setResult(null, null);
  animator.finish();
  const puzzle = app.puzzle;
  const start = app.state.slice() as State;
  solvePanel.setBusy(true, mode === 'human' ? 'Working out a human-style solution…' : 'Searching for a short solution…');
  const job = solver.solve(app.spec, start, mode, (f, note) =>
    solvePanel.setBusy(true, `${note ?? 'Searching'}… ${Math.round(f * 100)}%`, f),
  );
  solveJob = job;
  try {
    const result = await job.promise;
    if (solveJob !== job || puzzle !== app.puzzle) return;
    solveJob = null;
    solvePanel.setBusy(false);
    playback = new Playback(puzzle, start, result.moves, result.stages, driver, {
      onChange: (pb) => {
        if (pb !== playback) return;
        // Several turns land per frame at high speed: redrawing the text for each one is what
        // held playback back, so do it once a frame.
        if (pb.playing && pb.speed >= 5 && !pb.done) scheduleProgress();
        else showProgress();
      },
    });
    playback.setSpeed(solvePanel.speed);
    animator.steady = true;
    solvePanel.setResult(puzzle, result);
    solvePanel.setPosition(0, false, playback.currentStage?.label);
    window.__app.lastSolve = result;
    if (solvePanel.live) void playback.play();
    else {
      // Jumping to the end now would work through the whole solution in one go and freeze the page.
      const shown = playback;
      void shown.ready().then(() => {
        if (shown === playback && !shown.playing && shown.index === 0) shown.seek(result.moves.length);
      });
    }
  } catch (err) {
    if (solveJob !== job) return;
    solveJob = null;
    solvePanel.setBusy(false);
    if ((err as Error).name !== 'AbortError') solvePanel.setError((err as Error).message);
  }
}

let progressQueued = false;
function scheduleProgress() {
  if (progressQueued) return;
  progressQueued = true;
  requestAnimationFrame(() => {
    progressQueued = false;
    showProgress();
  });
}
function showProgress() {
  if (!playback) return;
  refreshStatus();
  solvePanel.setPosition(playback.index, playback.playing, playback.currentStage?.label);
}

function refreshStatus() {
  net.update(app.state);
  const solved = isSolved(app.puzzle, app.state);
  if (solved && !wasSolved) sound.solved();
  wasSolved = solved;
  if (playback && !solved) {
    panel.setStatus(`Showing the solution · move ${playback.index} of ${playback.moves.length}`, false);
    return;
  }
  panel.setStatus(solved ? 'Solved' : `Not solved · ${app.moveCount} turn${app.moveCount === 1 ? '' : 's'}`, solved);
}

function setShape(spec: string) {
  const puzzle = makeShape(spec); // throws a readable error on bad input; old puzzle stays
  dropSolution();
  app.spec = puzzle.def.id;
  app.puzzle = puzzle;
  app.state = solvedState(puzzle);
  app.moveCount = 0;
  wasSolved = true;
  const obj = view.showPuzzle(puzzle);
  obj.setColors(app.state);
  animator.attach(puzzle, obj);
  viewport.dataset.stickers = String(puzzle.stickers.length);
  viewport.dataset.spec = puzzle.def.id;
  panel.setPuzzle(puzzle.def.id, puzzle);
  viewTools.setPuzzle(puzzle, net.setPuzzle(puzzle));
  refreshStatus();
}

function doScramble() {
  dropSolution();
  animator.clear();
  const moves = scramble(app.puzzle);
  const s = applyMoves(app.puzzle, solvedState(app.puzzle), moves);
  app.state = s;
  app.moveCount = 0;
  view.current!.setColors(s);
  sound.scramble();
  panel.setScrambleText(
    moves.length > 60 ? `Scrambled with ${moves.length.toLocaleString()} random turns` : `Scramble: ${formatMoves(app.puzzle, moves)}`,
  );
  refreshStatus();
}

function doReset() {
  dropSolution();
  animator.clear();
  app.state = solvedState(app.puzzle);
  app.moveCount = 0;
  wasSolved = true;
  view.current!.setColors(app.state);
  panel.setScrambleText('');
  refreshStatus();
}

attachInput(view, {
  get puzzle() {
    return app.puzzle;
  },
  get inputEnabled() {
    return app.inputEnabled;
  },
  turn: (m) => userTurns([m]),
  hover: hoverSticker,
});

setShape(app.spec);

/** Handle for smoke tests and for later stages (solver playback). */
const handle = {
  get puzzle() {
    return app.puzzle;
  },
  get state() {
    return app.state;
  },
  set state(s: State) {
    animator.clear();
    settleTurnWaiters(true);
    app.state = s.slice() as State;
    view.current!.setColors(s);
    refreshStatus();
  },
  animator,
  view,
  panel,
  setShape,
  scramble: doScramble,
  reset: doReset,
  queue,
  solve: startSolve,
  get playback() {
    return playback;
  },
  solvePanel,
  lastSolve: null as import('./solver/types').SolveResult | null,
  setInputEnabled(on: boolean) {
    app.inputEnabled = on;
  },
  isSolved: () => isSolved(app.puzzle, app.state),
  get busy() {
    return animator.busy;
  },
  whenIdle: () => animator.whenIdle(),
  /** True when every sticker mesh shows the color the engine state says it should. */
  meshMatchesState(): boolean {
    const want = colors(app.puzzle, app.state);
    const obj = view.current!;
    for (let i = 0; i < want.length; i++) {
      if (obj.shown[i] !== want[i] || obj.colorAt(i) !== want[i]) return false;
    }
    return true;
  },

};
declare global {
  interface Window {
    __app: typeof handle;
  }
}
window.__app = handle;
