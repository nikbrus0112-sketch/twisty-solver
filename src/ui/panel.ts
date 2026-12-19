// Side panel: shape picker, cube size / custom cuboid size, move entry, turn buttons,
// plus the heads-up overlay (status, scramble text, Scramble/Reset) that main.ts puts on the viewport.
// Owned by Stage 2 (plan/stage2.md); UI rework 2026-12-19. Later stages add sections with `addSection`.
import { CATALOG, MAX_CUBE_SIZE, formatMove, type Move, type Puzzle } from '../engine';
import { h, icon } from './dom';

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
  /** Overlay for the 3D view: status, scramble text, Scramble and Reset. */
  readonly hud: HTMLElement;
  /** Refresh for a newly shown puzzle. */
  setPuzzle(spec: string, puzzle: Puzzle): void;
  setStatus(text: string, solved: boolean): void;
  setScrambleText(text: string): void;
  /** Append a section below the built-in ones. */
  addSection(title: string, body: HTMLElement): HTMLElement;
}

/** Above this many grips, turn buttons show outer faces plus a layer picker instead of one button per grip. */
const MAX_GRIP_BUTTONS = 21;

export function createPanel(root: HTMLElement, handlers: PanelHandlers): Panel {
  const el = h('aside', { className: 'panel panel-left' });
  root.appendChild(el);

  const brand = h('header', { className: 'brand' });
  brand.innerHTML = `<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
      <rect x="2" y="2" width="6" height="6" rx="1.2" fill="#f5f5f5"/><rect x="9" y="2" width="6" height="6" rx="1.2" fill="#ffd500"/><rect x="16" y="2" width="6" height="6" rx="1.2" fill="#4c8dff"/>
      <rect x="2" y="9" width="6" height="6" rx="1.2" fill="#3fbf7f"/><rect x="9" y="9" width="6" height="6" rx="1.2" fill="#f5f5f5"/><rect x="16" y="9" width="6" height="6" rx="1.2" fill="#ff6b3d"/>
      <rect x="2" y="16" width="6" height="6" rx="1.2" fill="#e5484d"/><rect x="9" y="16" width="6" height="6" rx="1.2" fill="#4c8dff"/><rect x="16" y="16" width="6" height="6" rx="1.2" fill="#ffd500"/>
    </svg><span>Twisty Solver</span>`;
  el.append(brand);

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

  // Any N×N×N cube.
  const cubeInput = h('input', {
    type: 'number',
    min: '2',
    max: String(MAX_CUBE_SIZE),
    step: '1',
    value: '3',
    className: 'dim',
    id: 'cube-n',
    ariaLabel: 'Cube size',
  });
  const cubeForm = h(
    'form',
    { className: 'custom-row', noValidate: true },
    cubeInput,
    h('span', { className: 'muted small', id: 'cube-n-label' }, 'layers per side'),
    h('button', { type: 'submit', id: 'build-cube', textContent: 'Build', className: 'push-right' }),
  );
  cubeForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const v = cubeInput.value.trim();
    if (!/^\d+$/.test(v) || Number(v) < 2 || Number(v) > MAX_CUBE_SIZE) {
      shapeError.textContent = `Cube size must be a whole number from 2 to ${MAX_CUBE_SIZE}.`;
      return;
    }
    tryPick(`cube-${Number(v)}`);
  });
  shapeSec.append(h('div', { className: 'group-label' }, `Any cube (2 to ${MAX_CUBE_SIZE})`), cubeForm);

  // Custom cuboid.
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
  const buildBtn = h('button', { type: 'submit', id: 'build-custom', textContent: 'Build', className: 'push-right' });
  const customForm = h(
    'form',
    { className: 'custom-row', noValidate: true },
    dimInputs[0],
    h('span', { className: 'times' }, '×'),
    dimInputs[1],
    h('span', { className: 'times' }, '×'),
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
  shapeSec.append(h('div', { className: 'group-label' }, 'Cuboid (width × height × depth)'), customForm, shapeError);

  function tryPick(spec: string) {
    try {
      handlers.pickShape(spec);
      shapeError.textContent = '';
    } catch (err) {
      shapeError.textContent = (err as Error).message;
    }
  }

  // ---- heads-up overlay on the 3D view
  const status = h('div', { className: 'status pill', id: 'status', role: 'status' });
  const scrambleText = h('div', { className: 'scramble-text', id: 'scramble-text' });
  const scrambleBtn = h('button', { type: 'button', className: 'primary', id: 'scramble', title: 'Scramble the puzzle' });
  scrambleBtn.append(icon('shuffle'), 'Scramble');
  const resetBtn = h('button', { type: 'button', id: 'reset', title: 'Back to solved' });
  resetBtn.append(icon('reset'), 'Reset');
  scrambleBtn.addEventListener('click', () => handlers.scramble());
  resetBtn.addEventListener('click', () => handlers.reset());
  const hud = h(
    'div',
    { className: 'hud' },
    h('div', { className: 'hud-left' }, status, scrambleText),
    h('div', { className: 'hud-right' }, scrambleBtn, resetBtn),
  );

  // ---- turning
  const actSec = section('Turn');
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

  actSec.append(h('div', { className: 'group-label' }, 'Click to turn · Shift-click or right-click to reverse'));
  const layerInput = h('input', { type: 'number', min: '1', value: '1', step: '1', className: 'dim', id: 'layer', ariaLabel: 'Layer' });
  const layerRow = h('label', { className: 'custom-row layer-row', hidden: true }, h('span', { className: 'muted small' }, 'Layer from the face'), layerInput);
  const gripGrid = h('div', { className: 'grips', id: 'grip-buttons' });
  actSec.append(layerRow, gripGrid);

  const help = h('details', { className: 'help' });
  help.innerHTML = `<summary>Mouse and keyboard</summary>
    <ul>
      <li><b>Drag a sticker</b> to turn that layer.</li>
      <li><b>Drag the background</b> to look around; scroll to zoom.</li>
      <li>A face letter (<kbd>R</kbd> <kbd>U</kbd> <kbd>F</kbd> <kbd>L</kbd> <kbd>D</kbd> <kbd>B</kbd>…) turns it clockwise; hold <kbd>Shift</kbd> for counter-clockwise.</li>
      <li>Press a <b>digit first</b> for an inner layer: <kbd>2</kbd> then <kbd>R</kbd> turns 2R.</li>
      <li>After solving: <kbd>Space</kbd> play or pause, <kbd>←</kbd> <kbd>→</kbd> step, <kbd>Home</kbd> <kbd>End</kbd> jump.</li>
    </ul>`;
  actSec.append(help);

  function section(title: string): HTMLElement {
    const s = h('section', {}, h('h2', {}, title));
    el.append(s);
    return s;
  }

  function gripButton(puzzle: Puzzle, label: string, title: string, gripFor: () => number | undefined): HTMLButtonElement {
    const b = h('button', { type: 'button', className: 'grip', textContent: label, title });
    const go = (reverse: boolean) => {
      const gi = gripFor();
      if (gi === undefined) return;
      const order = puzzle.grips[gi].order;
      handlers.turn({ grip: gi, amount: reverse ? (order === 2 ? 1 : order - 1) : 1 });
    };
    b.addEventListener('click', (e) => go(e.shiftKey));
    b.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      go(true);
    });
    return b;
  }

  return {
    el,
    hud,
    setPuzzle(spec, puzzle) {
      for (const [s, b] of shapeButtons) b.classList.toggle('active', s === spec);
      const dims = puzzle.def.dims;
      if (dims) {
        dims.forEach((d, i) => (dimInputs[i].value = String(d)));
        if (dims[0] === dims[1] && dims[1] === dims[2]) cubeInput.value = String(dims[0]);
      }
      gripGrid.replaceChildren();
      if (puzzle.grips.length <= MAX_GRIP_BUTTONS) {
        layerRow.hidden = true;
        for (const g of puzzle.grips) {
          const title = g.order === 2 ? `${g.name}2 (half turn)` : `${g.name} · Shift-click: ${formatMove(puzzle, { grip: g.index, amount: g.order - 1 })}`;
          gripGrid.append(gripButton(puzzle, g.name, title, () => g.index));
        }
      } else {
        // Big cube: one button per face, plus a layer number (1 = outer face).
        const faces = puzzle.grips.filter((g) => !/^\d/.test(g.name));
        const deepest = Math.max(1, ...puzzle.grips.map((g) => Number(/^(\d+)/.exec(g.name)?.[1] ?? 1)));
        layerInput.max = String(deepest);
        if (Number(layerInput.value) > deepest) layerInput.value = '1';
        layerRow.hidden = false;
        for (const g of faces) {
          const isSlice = /^[MES]$/.test(g.name);
          gripGrid.append(
            gripButton(puzzle, g.name, isSlice ? `${g.name} (middle slice)` : `${g.name} at the chosen layer`, () => {
              if (isSlice) return g.index;
              const d = Math.max(1, Math.min(deepest, Math.round(Number(layerInput.value) || 1)));
              return puzzle.gripByName.get(d === 1 ? g.name : `${d}${g.name}`);
            }),
          );
        }
      }
      scrambleText.textContent = '';
    },
    setStatus(text, solved) {
      status.textContent = text;
      status.classList.toggle('solved', solved);
    },
    setScrambleText(text) {
      scrambleText.textContent = text;
      scrambleText.title = text;
    },
    addSection(title, body) {
      const s = section(title);
      s.append(body);
      return s;
    },
  };
}
