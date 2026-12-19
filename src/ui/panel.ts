// Side panel: shape picker, custom cuboid size, scramble/reset, move entry.
// Owned by Stage 2 (plan/stage2.md). Later stages add sections with `addSection`.
import { CATALOG, MAX_CUBE_SIZE, formatMove, type Move, type Puzzle } from '../engine';

export interface PanelHandlers {
  /** Build a shape from a spec; throws a user-readable Error on bad input. */
  pickShape(spec: string): void;
  scramble(): void;
  reset(): void;
  /** Parse and play typed notation; throws on unknown moves. */
  playText(text: string): void;
  turn(move: Move): void;
}

export interface Panel {
  readonly el: HTMLElement;
  /** Refresh for a newly shown puzzle. */
  setPuzzle(spec: string, puzzle: Puzzle): void;
  setStatus(text: string, solved: boolean): void;
  setScrambleText(text: string): void;
  /** Append a section (e.g. the Stage 5 solve controls) below the built-in ones. */
  addSection(title: string, body: HTMLElement): HTMLElement;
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

export function createPanel(root: HTMLElement, handlers: PanelHandlers): Panel {
  const el = h('aside', { className: 'panel' });
  root.appendChild(el);

  el.append(h('h1', {}, 'Twisty Solver'));

  // ---- shapes
  const shapeSec = section('Puzzle');
  const shapeButtons = new Map<string, HTMLButtonElement>();
  const groups = [...new Set(CATALOG.map((c) => c.group))];
  for (const g of groups) {
    shapeSec.append(h('div', { className: 'group-label' }, g));
    const row = h('div', { className: 'chips' });
    for (const c of CATALOG.filter((c) => c.group === g)) {
      const b = h('button', { className: 'chip', type: 'button', textContent: c.label });
      b.dataset.spec = c.spec;
      b.addEventListener('click', () => tryPick(c.spec));
      shapeButtons.set(c.spec, b);
      row.append(b);
    }
    shapeSec.append(row);
  }

  shapeSec.append(h('div', { className: 'group-label' }, 'Custom size (width × height × depth)'));
  const dimInputs = [0, 1, 2].map((i) =>
    h('input', {
      type: 'number',
      min: '1',
      max: String(MAX_CUBE_SIZE),
      step: '1',
      value: ['2', '3', '5'][i],
      className: 'dim',
      ariaLabel: ['Width', 'Height', 'Depth'][i],
    }),
  );
  dimInputs.forEach((inp, i) => (inp.id = `dim-${'abc'[i]}`));
  const buildBtn = h('button', { type: 'submit', className: 'primary', id: 'build-custom', textContent: 'Build' });
  const customForm = h(
    'form',
    { className: 'custom-row', noValidate: true },
    dimInputs[0],
    h('span', {}, '×'),
    dimInputs[1],
    h('span', {}, '×'),
    dimInputs[2],
    buildBtn,
  );
  const shapeError = h('div', { className: 'error', id: 'shape-error', role: 'alert' });
  customForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const raw = dimInputs.map((d) => d.value.trim());
    if (raw.some((v) => !/^\d+$/.test(v))) {
      shapeError.textContent = `Each dimension must be a whole number from 1 to ${MAX_CUBE_SIZE}.`;
      return;
    }
    tryPick(`cuboid-${raw.map(Number).join('x')}`);
  });
  shapeSec.append(customForm, shapeError);

  function tryPick(spec: string) {
    try {
      handlers.pickShape(spec);
      shapeError.textContent = '';
    } catch (err) {
      shapeError.textContent = (err as Error).message;
    }
  }

  // ---- actions
  const actSec = section('Turn');
  const scrambleBtn = h('button', { type: 'button', className: 'primary', id: 'scramble', textContent: 'Scramble' });
  const resetBtn = h('button', { type: 'button', id: 'reset', textContent: 'Reset' });
  scrambleBtn.addEventListener('click', () => handlers.scramble());
  resetBtn.addEventListener('click', () => handlers.reset());
  const status = h('div', { className: 'status', id: 'status' });
  actSec.append(h('div', { className: 'row' }, scrambleBtn, resetBtn), status);
  const scrambleText = h('div', { className: 'scramble-text', id: 'scramble-text' });
  actSec.append(scrambleText);

  const movesInput = h('input', { type: 'text', id: 'moves-input', placeholder: "Type moves, e.g. R U R' U'", spellcheck: false });
  const movesForm = h('form', { className: 'row' }, movesInput, h('button', { type: 'submit', textContent: 'Go' }));
  const movesError = h('div', { className: 'error', id: 'moves-error', role: 'alert' });
  movesForm.addEventListener('submit', (e) => {
    e.preventDefault();
    try {
      handlers.playText(movesInput.value);
      movesError.textContent = '';
      movesInput.value = '';
    } catch (err) {
      movesError.textContent = (err as Error).message;
    }
  });
  actSec.append(movesForm, movesError);

  actSec.append(h('div', { className: 'group-label' }, 'Click a move · Shift-click or right-click for reverse'));
  const gripGrid = h('div', { className: 'grips', id: 'grip-buttons' });
  actSec.append(gripGrid);

  const help = h('details', { className: 'help' });
  help.innerHTML = `<summary>Controls</summary>
    <ul>
      <li><b>Drag a sticker</b> to turn that layer.</li>
      <li><b>Drag the background</b> to look around; scroll to zoom.</li>
      <li><b>Keys</b>: the letter of a face (R, U, F, L, D, B…) turns it clockwise; hold <b>Shift</b> for counter-clockwise.</li>
      <li>Press a <b>digit first</b> for an inner layer: <kbd>2</kbd> then <kbd>R</kbd> turns 2R.</li>
    </ul>`;
  actSec.append(help);

  function section(title: string): HTMLElement {
    const s = h('section', {}, h('h2', {}, title));
    el.append(s);
    return s;
  }

  return {
    el,
    setPuzzle(spec, puzzle) {
      for (const [s, b] of shapeButtons) b.classList.toggle('active', s === spec);
      if (puzzle.def.dims) puzzle.def.dims.forEach((d, i) => (dimInputs[i].value = String(d)));
      gripGrid.replaceChildren();
      for (const g of puzzle.grips) {
        const b = h('button', { type: 'button', className: 'grip', textContent: g.name });
        b.title = g.order === 2 ? `${g.name}2 (half turn)` : `${g.name} · Shift-click: ${formatMove(puzzle, { grip: g.index, amount: g.order - 1 })}`;
        const ccw = () => (g.order === 2 ? 1 : g.order - 1);
        b.addEventListener('click', (e) => handlers.turn({ grip: g.index, amount: e.shiftKey ? ccw() : 1 }));
        b.addEventListener('contextmenu', (e) => {
          e.preventDefault();
          handlers.turn({ grip: g.index, amount: ccw() });
        });
        gripGrid.append(b);
      }
      scrambleText.textContent = '';
    },
    setStatus(text, solved) {
      status.textContent = text;
      status.classList.toggle('solved', solved);
    },
    setScrambleText(text) {
      scrambleText.textContent = text;
    },
    addSection(title, body) {
      const s = section(title);
      s.append(body);
      return s;
    },
  };
}
