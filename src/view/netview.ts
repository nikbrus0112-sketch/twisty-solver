// Flat map of a cube or cuboid: all six faces unfolded (U on top; L F R B in a row; D under F).
// One pixel per sticker in an offscreen image, scaled up without smoothing, so 100×100×100
// (60,000 stickers) stays cheap. The layout and progress functions are pure (no DOM).
import type { Puzzle, State, Vec3 } from '../engine';

export type FaceName = 'F' | 'B' | 'R' | 'L' | 'U' | 'D';

export interface NetRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface NetLayout {
  /** Net size in cells. */
  width: number;
  height: number;
  faces: Record<FaceName, NetRect>;
  /** Cell column / row of each sticker position. */
  col: Int32Array;
  row: Int32Array;
  /** Face of each sticker position. */
  face: FaceName[];
}

/** Screen-right and screen-down directions of each face as it appears in the unfolded net. */
const AXES: Record<FaceName, { right: Vec3; down: Vec3 }> = {
  U: { right: [1, 0, 0], down: [0, 0, 1] },
  L: { right: [0, 0, 1], down: [0, -1, 0] },
  F: { right: [1, 0, 0], down: [0, -1, 0] },
  R: { right: [0, 0, -1], down: [0, -1, 0] },
  B: { right: [-1, 0, 0], down: [0, -1, 0] },
  D: { right: [1, 0, 0], down: [0, 0, -1] },
};

/** Net layout of a cube or cuboid; null for other shapes. */
export function netLayout(puzzle: Puzzle): NetLayout | null {
  const dims = puzzle.def.dims;
  if (!dims) return null;
  const [X, Y, Z] = dims;
  const faces: Record<FaceName, NetRect> = {
    U: { x: Z, y: 0, w: X, h: Z },
    L: { x: 0, y: Z, w: Z, h: Y },
    F: { x: Z, y: Z, w: X, h: Y },
    R: { x: Z + X, y: Z, w: Z, h: Y },
    B: { x: Z + X + Z, y: Z, w: X, h: Y },
    D: { x: Z, y: Z + Y, w: X, h: Z },
  };
  const n = puzzle.stickers.length;
  const col = new Int32Array(n);
  const row = new Int32Array(n);
  const face = new Array<FaceName>(n);
  for (const s of puzzle.stickers) {
    const name = puzzle.def.faces[s.face].name as FaceName;
    const r = faces[name];
    const { right, down } = AXES[name];
    const c = s.center;
    const u = c[0] * right[0] + c[1] * right[1] + c[2] * right[2];
    const v = c[0] * down[0] + c[1] * down[1] + c[2] * down[2];
    face[s.id] = name;
    col[s.id] = r.x + Math.round(u + r.w / 2 - 0.5);
    row[s.id] = r.y + Math.round(v + r.h / 2 - 0.5);
  }
  return { width: 2 * X + 2 * Z, height: Y + 2 * Z, faces, col, row, face };
}

/** For each face (def.faces order): fraction of its stickers that match its most common color. */
export function faceProgress(puzzle: Puzzle, state: State): number[] {
  const counts = new Int32Array(puzzle.def.palette.length);
  return puzzle.faceStickers.map((ids) => {
    counts.fill(0);
    let best = 0;
    for (let k = 0; k < ids.length; k++) {
      const c = ++counts[puzzle.stickers[state[ids[k]]].color];
      if (c > best) best = c;
    }
    return ids.length ? best / ids.length : 1;
  });
}

export interface NetMark extends NetRect {
  /** The rectangle covers its whole face (an outer layer's own face): outline it only. */
  full: boolean;
}

/** Bounding rectangle, per face and grip, of the cells the given grips move. */
export function markRects(puzzle: Puzzle, layout: NetLayout, grips: number[]): NetMark[] {
  const out: NetMark[] = [];
  for (const gi of grips) {
    const g = puzzle.grips[gi];
    if (!g) continue;
    const box = new Map<FaceName, [number, number, number, number]>();
    for (const id of g.src) {
      const x = layout.col[id];
      const y = layout.row[id];
      const b = box.get(layout.face[id]);
      if (!b) box.set(layout.face[id], [x, y, x, y]);
      else {
        if (x < b[0]) b[0] = x;
        if (y < b[1]) b[1] = y;
        if (x > b[2]) b[2] = x;
        if (y > b[3]) b[3] = y;
      }
    }
    for (const [name, [x0, y0, x1, y1]] of box) {
      const f = layout.faces[name];
      const w = x1 - x0 + 1;
      const h = y1 - y0 + 1;
      out.push({ x: x0, y: y0, w, h, full: w === f.w && h === f.h });
    }
  }
  return out;
}

export interface NetView {
  readonly el: HTMLElement;
  /** Show this puzzle; false (and hidden) for shapes without a net here. */
  setPuzzle(puzzle: Puzzle): boolean;
  /** Redraw from this state soon (coalesced, at most ~15 per second). */
  update(state: State): void;
  /** Highlight the layers of these grips; null clears. */
  markLayers(grips: number[] | null): void;
}

const MIN_GAP_MS = 66;
const MARK_COLOR = '#ff2bd6';

export function createNetView(opts: { onFaceClick?(face: FaceName): void } = {}): NetView {
  const el = document.createElement('div');
  el.className = 'netview';
  const canvas = document.createElement('canvas');
  canvas.style.display = 'block';
  canvas.style.width = '100%';
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', 'Flat map of all six faces');
  if (opts.onFaceClick) canvas.style.cursor = 'pointer';
  el.append(canvas);

  const off = document.createElement('canvas');
  let puzzle: Puzzle | null = null;
  let layout: NetLayout | null = null;
  let image: ImageData | null = null;
  let pixels: Uint32Array | null = null;
  let palette: Uint32Array = new Uint32Array(0);
  let state: State | null = null;
  let marks: number[] | null = null;
  let scheduled = false;
  let lastDraw = -Infinity;

  const request = () => {
    if (scheduled) return;
    scheduled = true;
    const frame = () => requestAnimationFrame(draw);
    const wait = MIN_GAP_MS - (performance.now() - lastDraw);
    if (wait > 0) setTimeout(frame, wait);
    else frame();
  };

  function draw() {
    scheduled = false;
    if (!puzzle || !layout || !image || !pixels) return;
    const cssW = canvas.clientWidth;
    if (!cssW) return; // not on screen; the ResizeObserver redraws once it is
    lastDraw = performance.now();
    const dpr = window.devicePixelRatio || 1;
    const W = Math.round(cssW * dpr);
    const cell = W / layout.width;
    const H = Math.max(1, Math.round(layout.height * cell));
    if (canvas.width !== W) canvas.width = W;
    if (canvas.height !== H) canvas.height = H;

    const { col, row, width } = layout;
    for (let i = 0; i < col.length; i++) {
      const s = state ? state[i] : i;
      pixels[row[i] * width + col[i]] = palette[puzzle.stickers[s].color];
    }
    off.getContext('2d')!.putImageData(image, 0, 0);

    const ctx = canvas.getContext('2d')!;
    ctx.clearRect(0, 0, W, H);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(off, 0, 0, W, layout.height * cell);

    // Sticker gaps when there is room, and always an outline around each face.
    const rects = Object.entries(layout.faces) as [FaceName, NetRect][];
    ctx.strokeStyle = '#08090b';
    ctx.lineWidth = Math.max(1, dpr);
    ctx.beginPath();
    for (const [, f] of rects) {
      if (cell >= 5 * dpr) {
        for (let i = 1; i < f.w; i++) {
          ctx.moveTo((f.x + i) * cell, f.y * cell);
          ctx.lineTo((f.x + i) * cell, (f.y + f.h) * cell);
        }
        for (let j = 1; j < f.h; j++) {
          ctx.moveTo(f.x * cell, (f.y + j) * cell);
          ctx.lineTo((f.x + f.w) * cell, (f.y + j) * cell);
        }
      }
      ctx.rect(f.x * cell, f.y * cell, f.w * cell, f.h * cell);
    }
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const [name, f] of rects) {
      const size = Math.min(Math.min(f.w, f.h) * cell * 0.55, 18 * dpr);
      if (size < 7 * dpr) continue;
      const x = (f.x + f.w / 2) * cell;
      const y = (f.y + f.h / 2) * cell;
      ctx.font = `600 ${size}px system-ui, sans-serif`;
      ctx.lineWidth = Math.max(2, size / 6);
      ctx.strokeStyle = 'rgba(0,0,0,0.3)';
      ctx.strokeText(name, x, y);
      ctx.fillStyle = 'rgba(255,255,255,0.65)';
      ctx.fillText(name, x, y);
    }

    if (marks?.length) {
      const min = 2 * dpr;
      for (const m of markRects(puzzle, layout, marks)) {
        let x = m.x * cell;
        let y = m.y * cell;
        let w = m.w * cell;
        let h = m.h * cell;
        if (w < min) [x, w] = [x - (min - w) / 2, min];
        if (h < min) [y, h] = [y - (min - h) / 2, min];
        if (m.full) {
          ctx.strokeStyle = MARK_COLOR;
          ctx.lineWidth = min;
          ctx.strokeRect(x + min / 2, y + min / 2, w - min, h - min);
        } else {
          ctx.fillStyle = MARK_COLOR;
          ctx.fillRect(x, y, w, h);
        }
      }
    }
  }

  canvas.addEventListener('click', (e) => {
    if (!layout || !opts.onFaceClick) return;
    const r = canvas.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * layout.width;
    const y = ((e.clientY - r.top) / r.height) * layout.height;
    for (const [name, f] of Object.entries(layout.faces) as [FaceName, NetRect][]) {
      if (x >= f.x && x < f.x + f.w && y >= f.y && y < f.y + f.h) return opts.onFaceClick(name);
    }
  });

  if (typeof ResizeObserver !== 'undefined') new ResizeObserver(request).observe(canvas);

  return {
    el,
    setPuzzle(p) {
      layout = netLayout(p);
      puzzle = layout ? p : null;
      state = null;
      marks = null;
      el.hidden = !layout;
      el.style.display = layout ? '' : 'none';
      if (!layout) return false;
      off.width = layout.width;
      off.height = layout.height;
      image = new ImageData(layout.width, layout.height);
      pixels = new Uint32Array(image.data.buffer);
      // "#rrggbb" to a little-endian RGBA word.
      palette = Uint32Array.from(p.def.palette, (c) => {
        const v = parseInt(c.slice(1), 16);
        return (0xff000000 | ((v & 0xff) << 16) | (v & 0xff00) | (v >> 16)) >>> 0;
      });
      canvas.style.aspectRatio = `${layout.width} / ${layout.height}`;
      request();
      return true;
    },
    update(s) {
      state = s;
      request();
    },
    markLayers(grips) {
      marks = grips;
      request();
    },
  };
}
