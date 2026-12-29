// Side panel: shape picker, cube size / custom cuboid size, move entry, turn buttons,
// plus the heads-up overlay (status, scramble text, Scramble/Reset) that main.ts puts on the viewport.
// Owned by Stage 2 (plan/stage2.md); UI rework 2026-12-19. Later stages add sections with `addSection`.
import { CATALOG, MAX_CUBE_SIZE, SHAPE_SIZES, formatMove, shapeSpec, type Move, type Puzzle, type SizedFamily } from '../engine';
import { h, icon } from './dom';

export interface PanelHandlers {
  /** Build a shape from a spec; throws a user-readable Error on bad input. */
  pickShape(spec: string): void;
  scramble(): void;
  reset(): void;
  /** Parse and play typed notation; throws on unknown moves. */
  playText(text: string): void;
  turn(move: Move): void;
  /** Outline the layer(s) these grips would turn, or clear with null. */
  preview(grips: number[] | null): void;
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
  let sizeRow: HTMLElement;
  let sizedFamily: SizedFamily | undefined;
  let syncSize: (family: string, size: number | undefined) => void = () => {};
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
    if (CATALOG.some((c) => c.group === g && SHAPE_SIZES.some((s) => s.family === c.spec))) shapeSec.append(shapeSizeRow());
  }

  /** Layer count for the shapes that come in sizes; shown while one of them is picked. */
  function shapeSizeRow(): HTMLElement {
    const slider = h('input', { type: 'range', step: '1', id: 'shape-size', ariaLabel: 'Layers' });
    const out = h('output', { className: 'size-out', id: 'shape-size-out' });
    const label = h('span', { className: 'muted small' });
    sizeRow = h('div', { className: 'custom-row size-row', hidden: true }, label, slider, out);
    const show = () => {
      out.textContent = slider.value;
    };
    slider.addEventListener('input', show);
    slider.addEventListener('change', () => tryPick(shapeSpec(sizedFamily!, Number(slider.value))));
    syncSize = (family, size) => {
      const info = SHAPE_SIZES.find((s) => s.family === family);
      sizeRow.hidden = !info;
      if (!info) return;
      sizedFamily = info.family;
      slider.min = String(info.min);
      slider.max = String(info.max);
      slider.value = String(size ?? info.defaultSize);
      label.textContent = `${info.label} layers`;
      show();
    };
    return sizeRow;
  }

  // Any N×N×N cube: a slider (finer at the small end), an exact number box and a few big presets.
  const SLIDER_STEPS = 1000;
  const toSlider = (n: number) => Math.round((Math.log(n / 2) / Math.log(MAX_CUBE_SIZE / 2)) * SLIDER_STEPS);
  const fromSlider = (v: number) => Math.round(2 * (MAX_CUBE_SIZE / 2) ** (v / SLIDER_STEPS));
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
  const cubeSlider = h('input', { type: 'range', min: '0', max: String(SLIDER_STEPS), value: String(toSlider(3)), id: 'cube-slider', ariaLabel: 'Cube size slider' });
  const sizeInfo = h('div', { className: 'muted small', id: 'cube-info' });
  const showSizeInfo = (n: number) => {
    sizeInfo.textContent = `${n}×${n}×${n} · ${(6 * n * n).toLocaleString()} stickers`;
  };
  showSizeInfo(3);
  cubeSlider.addEventListener('input', () => {
    const n = fromSlider(Number(cubeSlider.value));
    cubeInput.value = String(n);
    showSizeInfo(n);
  });
  cubeSlider.addEventListener('change', () => tryPick(`cube-${fromSlider(Number(cubeSlider.value))}`));
  const cubeForm = h(
    'form',
    { className: 'custom-row', noValidate: true },
    cubeSlider,
    cubeInput,
    h('button', { type: 'submit', id: 'build-cube', textContent: 'Build' }),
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
  const presets = h('div', { className: 'presets' });
  for (const n of [10, 20, 33, 50, 100]) {
    const b = h('button', { type: 'button', className: 'ghost small-btn', textContent: `${n}³` });
    b.addEventListener('click', () => tryPick(`cube-${n}`));
    presets.append(b);
  }
  shapeSec.append(h('div', { className: 'group-label' }, `Any cube, up to ${MAX_CUBE_SIZE}×${MAX_CUBE_SIZE}×${MAX_CUBE_SIZE}`), cubeForm, sizeInfo, presets);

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
  const layerSlider = h('input', { type: 'range', min: '1', max: '1', value: '1', step: '1', id: 'layer-slider', ariaLabel: 'Layer slider' });
  const layerLabel = h('span', { className: 'muted small' });
  const layerHint = h('div', { className: 'muted small' }, 'Point at a face button to see which layer it turns.');
  const layerRow = h(
    'div',
    { className: 'layer-row', hidden: true },
    h('div', { className: 'custom-row' }, layerLabel, h('span', { className: 'push-right' }), layerInput),
    layerSlider,
    layerHint,
  );
  /** The face button last pointed at, so changing the layer number moves the outline. */
  let previewFace: (() => number | undefined) | null = null;
  const showPreview = () => {
    const g = previewFace?.();
    handlers.preview(g === undefined ? null : [g]);
  };
  layerSlider.addEventListener('input', () => {
    layerInput.value = layerSlider.value;
    showPreview();
  });
  layerInput.addEventListener('input', () => {
    layerSlider.value = layerInput.value;
    showPreview();
  });
  // A number past the deepest layer snaps to it, so the box never shows one thing and turns another.
  layerInput.addEventListener('change', () => {
    layerInput.value = String(Math.max(1, Math.min(Number(layerInput.max), Math.round(Number(layerInput.value) || 1))));
    layerSlider.value = layerInput.value;
    showPreview();
  });
  for (const el of [layerSlider, layerInput]) el.addEventListener('blur', () => handlers.preview(null));
  const gripGrid = h('div', { className: 'grips', id: 'grip-buttons' });
  actSec.append(layerRow, gripGrid);

  const help = h('details', { className: 'help' });
  help.innerHTML = `<summary>Mouse and keyboard</summary>
    <ul>
      <li><b>Drag a sticker</b> to turn that layer.</li>
      <li><b>Drag the background</b> (or right-drag, or Alt-drag anywhere) to look around; scroll to zoom.</li>
      <li>On cubes and cuboids, the buttons above the view look straight at one face, and <b>Map</b> shows all six flat.</li>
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
    const enter = () => {
      if (layerRow.hidden) return;
      previewFace = gripFor;
      showPreview();
    };
    b.addEventListener('pointerenter', enter);
    b.addEventListener('focus', enter);
    b.addEventListener('pointerleave', () => handlers.preview(null));
    b.addEventListener('blur', () => handlers.preview(null));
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
      const family = puzzle.def.family;
      const sized = SHAPE_SIZES.some((s) => s.family === family);
      for (const [s, b] of shapeButtons) b.classList.toggle('active', s === spec || (sized && s === family));
      syncSize(family, puzzle.def.size);
      const dims = puzzle.def.dims;
      if (dims) {
        dims.forEach((d, i) => (dimInputs[i].value = String(d)));
        if (dims[0] === dims[1] && dims[1] === dims[2]) {
          cubeInput.value = String(dims[0]);
          cubeSlider.value = String(toSlider(dims[0]));
          showSizeInfo(dims[0]);
        }
      }
      previewFace = null;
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
        layerSlider.max = String(deepest);
        if (Number(layerInput.value) > deepest) layerInput.value = '1';
        layerSlider.value = layerInput.value;
        layerRow.hidden = false;
        layerLabel.textContent = `Layer, counted in from the ${family === 'pyraminx' || family === 'skewb' ? 'corner' : 'face'}`;
        // The outline is only drawn on cubes and cuboids above 10 layers.
        layerHint.hidden = !(dims && Math.max(...dims) > 10);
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
