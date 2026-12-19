// App entry: wires the engine, the 3D view, input and the side panel.
// Owned by Stage 2 (plan/stage2.md).
import './ui/styles.css';
import {
  type Move,
  type Puzzle,
  type State,
  applyMove,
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
const panel = createPanel(root, {
  pickShape: (spec) => setShape(spec),
  scramble: doScramble,
  reset: doReset,
  playText: (text) => queue(parseMoves(app.puzzle, text)),
  turn: (m) => queue([m]),
});
root.appendChild(viewport);
const view = createRenderer(viewport);
view.onFrame((now) => animator.tick(now));

animator.onCommit = (m) => {
  app.state = applyMove(app.puzzle, app.state, m);
  app.moveCount++;
  view.current!.setColors(app.state);
  refreshStatus();
};

function queue(moves: Move[]) {
  animator.enqueue(moves);
}

function refreshStatus() {
  const solved = isSolved(app.puzzle, app.state);
  panel.setStatus(solved ? 'Solved' : `Not solved · ${app.moveCount} turn${app.moveCount === 1 ? '' : 's'}`, solved);
}

function setShape(spec: string) {
  const puzzle = makeShape(spec); // throws a readable error on bad input; old puzzle stays
  app.spec = puzzle.def.id;
  app.puzzle = puzzle;
  app.state = solvedState(puzzle);
  app.moveCount = 0;
  const obj = view.showPuzzle(puzzle);
  obj.setColors(app.state);
  animator.attach(puzzle, obj);
  viewport.dataset.stickers = String(puzzle.stickers.length);
  viewport.dataset.spec = puzzle.def.id;
  panel.setPuzzle(puzzle.def.id, puzzle);
  refreshStatus();
}

function doScramble() {
  animator.clear();
  const moves = scramble(app.puzzle);
  let s = solvedState(app.puzzle);
  for (const m of moves) s = applyMove(app.puzzle, s, m);
  app.state = s;
  app.moveCount = 0;
  view.current!.setColors(s);
  panel.setScrambleText(`Scramble: ${formatMoves(app.puzzle, moves)}`);
  refreshStatus();
}

function doReset() {
  animator.clear();
  app.state = solvedState(app.puzzle);
  app.moveCount = 0;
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
  turn: (m) => queue([m]),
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
    app.state = s;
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
    const shown = view.current!.shown;
    const meshes = view.current!.stickerMeshes;
    for (let i = 0; i < want.length; i++) {
      const mat = meshes[i].material as import("three").Material;
      if (shown[i] !== want[i] || mat.userData.colorIndex !== want[i]) return false;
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
