// Lattice model of an N×N×N cube used by the big-cube solver.
// A sticker is (axis of its normal, sign, cubie coords x, y, z in 0..N-1). Index =
// face·N² + u·N + v, face = 2·axis + (sign > 0), (u, v) = the two other coords in axis order.
// A move is (axis, layer, q): the layer with coord[axis] = layer turns q quarter turns
// right-handed about +axis.
import type { Move, Puzzle } from '../../engine';

const OTHER: [number, number][] = [
  [1, 2],
  [0, 2],
  [0, 1],
];

export class Grid {
  readonly size: number;
  constructor(readonly n: number) {
    this.size = 6 * n * n;
  }

  index(axis: number, sign: number, c: ArrayLike<number>): number {
    const [i, j] = OTHER[axis];
    return (2 * axis + (sign > 0 ? 1 : 0)) * this.n * this.n + c[i] * this.n + c[j];
  }

  decode(idx: number): { axis: number; sign: number; c: [number, number, number] } {
    const n = this.n;
    const face = Math.floor(idx / (n * n));
    const axis = face >> 1;
    const sign = face & 1 ? 1 : -1;
    const r = idx - face * n * n;
    const c: [number, number, number] = [0, 0, 0];
    const [i, j] = OTHER[axis];
    c[i] = Math.floor(r / n);
    c[j] = r % n;
    c[axis] = sign > 0 ? n - 1 : 0;
    return { axis, sign, c };
  }

  /** Where the sticker at `idx` goes under move (axis, layer, q). */
  turn(idx: number, axis: number, layer: number, q: number): number {
    const d = this.decode(idx);
    if (d.c[axis] !== layer) return idx;
    const m = this.n - 1;
    const c = d.c;
    const nv = [0, 0, 0];
    nv[d.axis] = d.sign;
    for (let k = 0; k < ((q % 4) + 4) % 4; k++) {
      if (axis === 0) {
        [c[1], c[2]] = [m - c[2], c[1]];
        [nv[1], nv[2]] = [-nv[2], nv[1]];
      } else if (axis === 1) {
        [c[2], c[0]] = [m - c[0], c[2]];
        [nv[2], nv[0]] = [-nv[0], nv[2]];
      } else {
        [c[0], c[1]] = [m - c[1], c[0]];
        [nv[0], nv[1]] = [-nv[1], nv[0]];
      }
    }
    const na = nv[0] ? 0 : nv[1] ? 1 : 2;
    return this.index(na, nv[na], c);
  }

  /** All sticker indices in a layer. */
  layer(axis: number, layer: number): number[] {
    const n = this.n;
    const out: number[] = [];
    for (let fa = 0; fa < 3; fa++) {
      for (let s = 0; s < 2; s++) {
        const base = (2 * fa + s) * n * n;
        if (fa === axis) {
          // The face itself, if this layer is that face's outer layer.
          if (layer === (s ? n - 1 : 0)) for (let r = 0; r < n * n; r++) out.push(base + r);
          continue;
        }
        const [i, j] = OTHER[fa];
        if (i === axis) for (let v = 0; v < n; v++) out.push(base + layer * n + v);
        else if (j === axis) for (let u = 0; u < n; u++) out.push(base + u * n + layer);
      }
    }
    return out.sort((a, b) => a - b);
  }
}

/** Links a Grid to an engine cube: positions and grips. */
export class EngineLink {
  readonly grid: Grid;
  /** posOf[grid index] = engine sticker position. */
  readonly posOf: Int32Array;
  /** grip[axis][layer] = engine grip turning that layer, with its normal's sign. */
  private readonly grip: { grip: number; sign: number }[][];

  constructor(readonly puzzle: Puzzle) {
    const n = puzzle.def.dims![0];
    this.grid = new Grid(n);
    const half = (n - 1) / 2;
    this.posOf = new Int32Array(this.grid.size).fill(-1);
    for (const s of puzzle.stickers) {
      const axis = Math.abs(s.normal[0]) > 0.5 ? 0 : Math.abs(s.normal[1]) > 0.5 ? 1 : 2;
      const sign = s.normal[axis] > 0 ? 1 : -1;
      const c = s.center.map((v, a) => (a === axis ? (sign > 0 ? n - 1 : 0) : Math.round(v + half)));
      this.posOf[this.grid.index(axis, sign, c)] = s.id;
    }
    this.grip = [0, 1, 2].map(() => []);
    for (const g of puzzle.grips) {
      const axis = Math.abs(g.normal[0]) > 0.5 ? 0 : Math.abs(g.normal[1]) > 0.5 ? 1 : 2;
      const sign = g.normal[axis] > 0 ? 1 : -1;
      for (let L = 0; L < n; L++) {
        const t = sign * (L - half);
        if (t > g.lo + 1e-6 && t < g.hi - 1e-6) this.grip[axis][L] = { grip: g.index, sign };
      }
    }
  }

  toMove(axis: number, layer: number, q: number): Move {
    const { grip, sign } = this.grip[axis][layer];
    q = ((q % 4) + 4) % 4;
    return { grip, amount: sign > 0 ? (4 - q) % 4 : q };
  }

  /** Inverse of toMove for a single-layer grip. */
  fromMove(m: Move): { axis: number; layer: number; q: number } {
    for (let axis = 0; axis < 3; axis++) {
      const L = this.grip[axis].findIndex((e) => e && e.grip === m.grip);
      if (L >= 0) {
        const sign = this.grip[axis][L].sign;
        return { axis, layer: L, q: sign > 0 ? (4 - m.amount) % 4 : m.amount % 4 };
      }
    }
    throw new Error('move not on this cube');
  }
}
