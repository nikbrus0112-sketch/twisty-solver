/**
 * Fast reduction solver for N×N×N cubes (N ≥ 4), tuned for short solutions on 4×4 to 6×6.
 *
 *   1. Centers: greedy. Each step takes whatever gains the most correct center stickers per
 *      move: a single turn, or a pure center commutator [X, C Y C'] where X and Y are sets of
 *      inner slices on one axis and C turns the face where they cross (it cycles |X|·|Y|
 *      center triples at once and touches nothing else).
 *   2. Edge parity: a wing orbit left as an odd permutation gets the parity algorithm once.
 *   3. Edge pairing: greedy over centre-preserving slice conjugates S (X Y X') S' with
 *      outer-turn setups, scored by how many wings agree in each edge slot.
 *   4. PLL parity (even N): a wide dedge swap if the reduced cube needs it.
 *   5. The reduced cube as a 3×3×3 with two-phase.
 * Works on its own sticker grid (src/solver/huge/grid.ts), so a solve takes milliseconds.
 */
import { type Move, type Puzzle, type State, simplify } from '../../engine';
import { EngineLink, Grid } from '../huge/grid';
import type { SolveOptions, SolveStage } from '../types';
import { Aborted } from './coord';
import { cubieSolvable, faceletsToCubie, solveFacelets, __internals } from './twophase';

/** Move = axis * 4N + layer * 4 + q (grid convention: q right-handed quarter turns about +axis). */
type Mv = number;

interface Tables {
  n: number;
  grid: Grid;
  /** dst[(axis * n + layer) * 4 + q] = where each sticker goes (identity outside the layer). */
  dst: Int32Array[];
  /** Stickers of each layer (for applying a move cheaply). */
  layerIds: Int32Array[];
  /** Center stickers of each layer. */
  cLayer: Int32Array[];
  centers: Int32Array;
  isCenter: Uint8Array;
  /** Center templates: per template, flattened [x, y, p, q, r] per crossing center. */
  ctemps: {
    a: number;
    alpha: number;
    I: [number, number, number];
    gamma: number;
    beta: number;
    e: Int32Array;
  }[];
  /** Wing slots: per slot, sticker pairs [a0, b0, a1, b1, ...] along the edge (t = 1..n-2). */
  slots: Int32Array[];
  /** Middle edge position index in a slot (odd n), else -1. */
  mid: number;
  wingStickers: Int32Array;
  slotOf: Int32Array;
  macros: Macro[];
  /** Pure wing 3-cycles [S, X Y X'] (S one inner slice): from/to over wing stickers. Built on first use. */
  cycles: () => Macro[];
  setups: Mv[];
}

interface Macro {
  moves: Mv[];
  /** Wing sticker moves: from[k] -> to[k]. */
  from: Int32Array;
  to: Int32Array;
  slots: Int32Array;
}

const cache = new Map<number, Tables>();

const mv = (n: number, axis: number, layer: number, q: number): Mv => axis * 4 * n + layer * 4 + (((q % 4) + 4) % 4);
const mvAxis = (n: number, m: Mv) => Math.floor(m / (4 * n));
const mvLayer = (n: number, m: Mv) => Math.floor((m % (4 * n)) / 4);
const mvQ = (m: Mv) => m % 4;
const inv = (m: Mv) => m - (m % 4) + ((4 - (m % 4)) % 4);

/** Standard face turn (clockwise seen from outside) of the face (axis, sign) at depth d (1 = outer). */
function faceTurn(n: number, axis: number, sign: number, depth: number, amount: number): Mv {
  const layer = sign > 0 ? n - depth : depth - 1;
  return mv(n, axis, layer, sign > 0 ? 4 - amount : amount);
}

const FACES: Record<string, [number, number]> = {
  R: [0, 1],
  L: [0, -1],
  U: [1, 1],
  D: [1, -1],
  F: [2, 1],
  B: [2, -1],
};

/** Parse moves like "R U' r2 3Uw2" (lowercase = depth `inner`, w = wide up to `inner`). */
export function parseGrid(n: number, text: string, inner = 2): Mv[] {
  const out: Mv[] = [];
  for (const tok of text.trim().split(/\s+/)) {
    const m = /^(\d*)([RLUDFBrludfb])(w?)(2|')?$/.exec(tok);
    if (!m) throw new Error(`bad move ${tok}`);
    const lower = m[2] === m[2].toLowerCase();
    const [axis, sign] = FACES[m[2].toUpperCase()];
    const amount = m[4] === '2' ? 2 : m[4] === "'" ? 3 : 1;
    const depth = m[1] ? Number(m[1]) : lower ? inner : 1;
    if (m[3]) for (let d = 1; d <= depth; d++) out.push(faceTurn(n, axis, sign, d, amount));
    else out.push(faceTurn(n, axis, sign, depth, amount));
  }
  return out;
}

export function tables(n: number): Tables {
  const hit = cache.get(n);
  if (hit) return hit;
  const grid = new Grid(n);
  const size = grid.size;
  const dst: Int32Array[] = [];
  const layerIds: Int32Array[] = [];
  for (let axis = 0; axis < 3; axis++) {
    for (let layer = 0; layer < n; layer++) {
      const ids = Int32Array.from(grid.layer(axis, layer));
      layerIds.push(ids);
      for (let q = 0; q < 4; q++) {
        const d = new Int32Array(size);
        for (let i = 0; i < size; i++) d[i] = i;
        for (const i of ids) d[i] = grid.turn(i, axis, layer, q);
        dst.push(d);
      }
    }
  }
  const turnPos = (pos: number, m: Mv) => dst[m][pos];

  // Centers.
  const isCenter = new Uint8Array(size);
  const centers: number[] = [];
  for (let i = 0; i < size; i++) {
    const r = i % (n * n);
    const u = Math.floor(r / n);
    const v = r % n;
    if (u > 0 && u < n - 1 && v > 0 && v < n - 1) {
      isCenter[i] = 1;
      centers.push(i);
    }
  }
  const odd = n % 2 === 1;
  const mid = (n - 1) / 2;
  const ctemps: Tables['ctemps'] = [];
  for (let axisI = 0; axisI < 3; axisI++) {
    for (const signI of [-1, 1]) {
      const layerI = signI > 0 ? n - 1 : 0;
      for (let a = 0; a < 3; a++) {
        if (a === axisI) continue;
        for (let alpha = 1; alpha < 4; alpha++) {
          for (const gamma of [1, 3]) {
            for (let beta = 1; beta < 4; beta++) {
              const e: number[] = [];
              for (const p of centers) {
                const d = grid.decode(p);
                if (d.axis !== axisI || d.sign !== signI) continue;
                if (odd && d.c.every((v, k) => k === axisI || v === mid)) continue;
                const x = d.c[a];
                const cp = turnPos(p, mv(n, axisI, layerI, gamma));
                const y = grid.decode(cp).c[a];
                if (x === y) continue;
                const q = turnPos(p, mv(n, a, x, 4 - alpha));
                const r = turnPos(turnPos(cp, mv(n, a, y, 4 - beta)), mv(n, axisI, layerI, 4 - gamma));
                e.push(x, y, p, q, r);
              }
              ctemps.push({
                a,
                alpha,
                I: [axisI, signI, layerI],
                gamma,
                beta,
                e: Int32Array.from(e),
              });
            }
          }
        }
      }
    }
  }

  // Wing slots: edges are where two faces meet; the third axis runs along the edge.
  const slots: Int32Array[] = [];
  const slotOf = new Int32Array(size).fill(-1);
  const wingList: number[] = [];
  for (let ea = 0; ea < 3; ea++) {
    const [b, c] = [0, 1, 2].filter((k) => k !== ea);
    for (const sb of [-1, 1]) {
      for (const sc of [-1, 1]) {
        const arr: number[] = [];
        for (let t = 1; t < n - 1; t++) {
          const co = [0, 0, 0];
          co[ea] = t;
          co[b] = sb > 0 ? n - 1 : 0;
          co[c] = sc > 0 ? n - 1 : 0;
          arr.push(grid.index(b, sb, co), grid.index(c, sc, co));
        }
        arr.forEach((s) => {
          slotOf[s] = slots.length;
          wingList.push(s);
        });
        slots.push(Int32Array.from(arr));
      }
    }
  }
  const wingStickers = Int32Array.from(wingList);

  // Pairing macros: S (X Y X') S' with S one inner slice, X a ring face turn, Y a turn of a face on S's axis.
  const macros: Macro[] = [];
  const seen = new Set<string>();
  const follow = (pos: number, moves: Mv[]) => {
    for (const m of moves) pos = dst[m][pos];
    return pos;
  };
  for (let a = 0; a < 3; a++) {
    const ring = [0, 1, 2].filter((k) => k !== a);
    for (let x = 1; x < n - 1; x++) {
      if (odd && x === mid) continue;
      for (let alpha = 1; alpha < 4; alpha++) {
        for (const ra of ring) {
          for (const rl of [0, n - 1]) {
            for (let xq = 1; xq < 4; xq++) {
              for (const yl of [0, n - 1]) {
                for (let yq = 1; yq < 4; yq++) {
                  const X = mv(n, ra, rl, xq);
                  const Y = mv(n, a, yl, yq);
                  const S = mv(n, a, x, alpha);
                  const moves = [S, X, Y, inv(X), inv(S)];
                  const from: number[] = [];
                  const to: number[] = [];
                  for (const w of wingList) {
                    const d = follow(w, moves);
                    if (d !== w) {
                      from.push(w);
                      to.push(d);
                    }
                  }
                  const key = from.map((f, i) => `${f}>${to[i]}`).join(',');
                  if (seen.has(key)) continue;
                  seen.add(key);
                  const sl = new Set(from.map((f) => slotOf[f]));
                  macros.push({
                    moves,
                    from: Int32Array.from(from),
                    to: Int32Array.from(to),
                    slots: Int32Array.from(sl),
                  });
                }
              }
            }
          }
        }
      }
    }
  }
  // Flip macros: S W S' with W = R U R' F R' F' R and its images (zero net turn on S's ring faces).
  const flipBase: [number, number, number][] = [
    [0, 1, 1],
    [1, 1, 1],
    [0, 1, 3],
    [2, 1, 1],
    [0, 1, 3],
    [2, 1, 3],
    [0, 1, 1],
  ]; // (axis, sign, amount) of R U R' F R' F' R
  const flipWs: [number, number, number][][] = [];
  const flipSeen = new Set<string>();
  for (const rot of ROT_MATRICES) {
    for (const mirror of [false, true]) {
      const w = flipBase.map(([ax, sg, am]) => {
        const v = [0, 0, 0];
        v[ax] = sg;
        let r = rot(v);
        if (mirror) r = [-r[0], r[1], r[2]];
        const na = r.findIndex((z) => z !== 0);
        return [na, r[na], mirror ? 4 - am : am] as [number, number, number];
      });
      for (const ww of [
        w,
        w
          .slice()
          .reverse()
          .map(([a2, s2, m2]) => [a2, s2, 4 - m2] as [number, number, number]),
      ]) {
        const k = ww.map((z) => z.join(':')).join(',');
        if (!flipSeen.has(k)) {
          flipSeen.add(k);
          flipWs.push(ww);
        }
      }
    }
  }
  for (let a = 0; a < 3; a++) {
    for (const W of flipWs) {
      const net = new Map<string, number>();
      for (const [ax, sg, am] of W) net.set(`${ax}${sg}`, ((net.get(`${ax}${sg}`) ?? 0) + am) % 4);
      if ([...net].some(([k, v]) => Number(k[0]) !== a && v !== 0)) continue;
      const wm = W.map(([ax, sg, am]) => faceTurn(n, ax, sg, 1, am));
      for (let x = 1; x < n - 1; x++) {
        if (odd && x === mid) continue;
        for (let alpha = 1; alpha < 4; alpha++) {
          const S = mv(n, a, x, alpha);
          const moves = [S, ...wm, inv(S)];
          const from: number[] = [];
          const to: number[] = [];
          for (const w of wingList) {
            const d = follow(w, moves);
            if (d !== w) {
              from.push(w);
              to.push(d);
            }
          }
          const key = from.map((f, i) => `${f}>${to[i]}`).join(',');
          if (seen.has(key)) continue;
          seen.add(key);
          const sl = new Set(from.map((f) => slotOf[f]));
          macros.push({
            moves,
            from: Int32Array.from(from),
            to: Int32Array.from(to),
            slots: Int32Array.from(sl),
          });
        }
      }
    }
  }
  const setups: Mv[] = [];
  for (let a = 0; a < 3; a++) for (const l of [0, n - 1]) for (let q = 1; q < 4; q++) setups.push(mv(n, a, l, q));
  let cyclesMemo: Macro[] | null = null;
  const cycles = (): Macro[] => {
    if (cyclesMemo) return cyclesMemo;
    const out: Macro[] = [];
    const mark = new Int32Array(size);
    let stamp = 0;
    for (let a = 0; a < 3; a++) {
      for (let x = 1; x < n - 1; x++) {
        if (odd && x === mid) continue;
        for (let alpha = 1; alpha < 4; alpha++) {
          const S = mv(n, a, x, alpha);
          for (const X of setups) {
            for (const Y of setups) {
              if (Math.floor(X / 4) === Math.floor(Y / 4)) continue;
              const B = [X, Y, inv(X)];
              const moves = [S, ...B, inv(S), X, inv(Y), inv(X)];
              const from: number[] = [];
              const to: number[] = [];
              let pure = true;
              // Only stickers of the three turned layers can move.
              stamp++;
              for (const L of [S, X, Y]) {
                const ids = layerIds[Math.floor(L / 4)];
                for (let k = 0; k < ids.length && pure; k++) {
                  const i = ids[k];
                  if (mark[i] === stamp) continue;
                  mark[i] = stamp;
                  const d = follow(i, moves);
                  if (d === i) continue;
                  if (slotOf[i] < 0 || from.length === 6) pure = false;
                  from.push(i);
                  to.push(d);
                }
                if (!pure) break;
              }
              if (!pure || from.length !== 6) continue;
              const key = from.map((f, i) => `${f}>${to[i]}`).join(',');
              if (seen.has(key)) continue;
              seen.add(key);
              out.push({
                moves,
                from: Int32Array.from(from),
                to: Int32Array.from(to),
                slots: Int32Array.from(new Set(from.map((f) => slotOf[f]))),
              });
            }
          }
        }
      }
    }
    return (cyclesMemo = out);
  };
  const t: Tables = {
    n,
    grid,
    dst,
    layerIds,
    cLayer: layerIds.map((ids) => ids.filter((i) => isCenter[i])),
    centers: Int32Array.from(centers),
    isCenter,
    ctemps,
    slots,
    mid: odd ? mid - 1 : -1,
    wingStickers,
    slotOf,
    macros,
    cycles,
    setups,
  };
  cache.set(n, t);
  return t;
}

/** Rotations of the cube as face permutations: rot[f] = face whose color face f shows. */
function faceRotations(): number[][] {
  // Faces as (axis, sign) -> index 2 * axis + (sign > 0), matching Grid.
  const vecs = [0, 1, 2, 3, 4, 5].map((f) => {
    const v = [0, 0, 0];
    v[f >> 1] = f & 1 ? 1 : -1;
    return v;
  });
  const idx = (v: number[]) => vecs.findIndex((w) => w[0] === v[0] && w[1] === v[1] && w[2] === v[2]);
  const gens = [(v: number[]) => [v[0], -v[2], v[1]], (v: number[]) => [v[2], v[1], -v[0]]];
  const out: number[][] = [[0, 1, 2, 3, 4, 5]];
  const seen = new Set([out[0].join()]);
  for (let i = 0; i < out.length; i++) {
    for (const g of gens) {
      const nx = out[i].map((f) => idx(g(vecs[f])));
      if (!seen.has(nx.join())) {
        seen.add(nx.join());
        out.push(nx);
      }
    }
  }
  return out;
}
const ROTATIONS = faceRotations();

/** The 24 rotations as functions on integer vectors. */
const ROT_MATRICES: ((v: number[]) => number[])[] = (() => {
  const gens = [(v: number[]) => [v[0], -v[2], v[1]], (v: number[]) => [v[2], v[1], -v[0]]];
  const out: ((v: number[]) => number[])[] = [(v) => v.slice()];
  const sig = (f: (v: number[]) => number[]) => [f([1, 0, 0]), f([0, 1, 0])].join();
  const seen = new Set([sig(out[0])]);
  for (let i = 0; i < out.length; i++) {
    for (const g of gens) {
      const f = out[i];
      const h = (v: number[]) => g(f(v));
      if (!seen.has(sig(h))) {
        seen.add(sig(h));
        out.push(h);
      }
    }
  }
  return out;
})();

export interface NxNResult {
  moves: Move[];
  stages: SolveStage[];
}

export function solveNxN(p: Puzzle, s: State, opts: SolveOptions = {}): NxNResult {
  const check = () => {
    if (opts.signal?.aborted) throw new Aborted();
  };
  const link = new EngineLink(p);
  const n = link.grid.n;
  const t = tables(n);
  const size = t.grid.size;
  const nn = n * n;
  const col = new Uint8Array(size);
  const id = new Int32Array(size);
  for (let i = 0; i < size; i++) {
    id[i] = s[link.posOf[i]];
    col[i] = p.stickers[id[i]].color;
  }
  // Grid index of each engine position (to read sticker ids as home grid positions).
  const gridOf = new Int32Array(size);
  for (let i = 0; i < size; i++) gridOf[link.posOf[i]] = i;
  const solvedCol = new Uint8Array(6);
  for (let f = 0; f < 6; f++) solvedCol[f] = p.stickers[link.posOf[f * nn + n + 1]].color;

  const out: Mv[] = [];
  const stages: { label: string; end: number }[] = [];
  const tmpC = new Uint8Array(size);
  const tmpI = new Int32Array(size);
  const apply = function apply(m: Mv) {
    if (m % 4 === 0) return;
    const ids = t.layerIds[Math.floor(m / 4)];
    const d = t.dst[m];
    for (let k = 0; k < ids.length; k++) {
      const i = ids[k];
      tmpC[i] = col[i];
      tmpI[i] = id[i];
    }
    for (let k = 0; k < ids.length; k++) {
      const i = ids[k];
      col[d[i]] = tmpC[i];
      id[d[i]] = tmpI[i];
    }
    out.push(m);
  };
  const applyAll = (ms: Mv[]) => ms.forEach(apply);
  const odd = n % 2 === 1;
  const mid = (n - 1) / 2;

  // ---- target colors of the faces --------------------------------------------------
  const T = new Uint8Array(6);
  if (odd) {
    for (let f = 0; f < 6; f++) T[f] = col[f * nn + mid * n + mid];
  } else {
    let best = -1;
    for (const rot of ROTATIONS) {
      let score = 0;
      for (const c of t.centers) if (col[c] === solvedCol[rot[Math.floor(c / nn)]]) score++;
      if (score > best) {
        best = score;
        for (let f = 0; f < 6; f++) T[f] = solvedCol[rot[f]];
      }
    }
  }
  const tgtArr = new Uint8Array(size);
  for (let i = 0; i < size; i++) tgtArr[i] = T[Math.floor(i / nn)];
  const tgt = (i: number) => tgtArr[i];

  // ---- 1. centers ------------------------------------------------------------------
  solveCenters(t, col, tgtArr, apply, check);
  stages.push({ label: 'Centers', end: out.length });

  // ---- 2. edge parity per wing orbit -------------------------------------------------
  for (let k = 1; k < n - 1 - k; k++) {
    if (wingOrbitOdd(t, id, gridOf, k)) applyAll(parseGrid(n, "r2 B2 U2 l U2 r' U2 r U2 F2 r F2 l' B2 r2", k + 1));
  }
  stages.push({ label: 'Parity', end: out.length });

  // ---- 3. edge pairing -------------------------------------------------------------------
  check();
  if (!pairEdges(t, col, applyAll, check)) {
    // Stuck: give every wing a target slot and finish with pure wing 3-cycles.
    const ok = finishWings(t, col, T, applyAll, check);
    if (!ok) throw new Error(`${n}×${n}×${n}: edge pairing got stuck`);
  }
  stages.push({ label: 'Edge pairing', end: out.length });

  // ---- 4/5. as a 3×3 -----------------------------------------------------------------
  const ref = odd ? mid : 1;
  const fc = () => {
    const f = new Uint8Array(54);
    const name = new Uint8Array(256);
    // Kociemba face order U R F D L B -> grid faces.
    const gridFace = [3, 1, 5, 2, 0, 4];
    for (let k = 0; k < 6; k++) name[T[gridFace[k]]] = k;
    __internals.GEOM.forEach((g, i) => {
      const axis = g.nrm.findIndex((v) => v !== 0);
      const c = g.pos.map((v, k) => (k === axis ? 0 : v < 0 ? 0 : v > 0 ? n - 1 : ref));
      c[axis] = g.nrm[axis] > 0 ? n - 1 : 0;
      f[i] = name[col[t.grid.index(axis, g.nrm[axis], c)]];
    });
    return f;
  };
  let f3 = fc();
  if (!odd && !cubieSolvable(faceletsToCubie(f3))) {
    // Dedge swap (PLL parity) with every inner slice of the R half.
    const r = Array.from({ length: n / 2 - 1 }, (_, i) => `${i + 2}R2`).join(' ');
    const uw = Array.from({ length: n / 2 }, (_, i) => `${i + 1}U2`).join(' ');
    applyAll(parseGrid(n, `${r} U2 ${r} ${uw} ${r} ${uw}`));
    f3 = fc();
  }
  stages.push({ label: 'Parity', end: out.length });
  const gridOfK = [
    [1, 1],
    [0, 1],
    [2, 1],
    [1, -1],
    [0, -1],
    [2, -1],
  ];
  for (const [face, amount] of solveFacelets(f3, { check, budgetMs: 5 })) {
    const [axis, sign] = gridOfK[face];
    apply(faceTurn(n, axis, sign, 1, amount));
  }
  stages.push({ label: '3×3 stage (two-phase)', end: out.length });

  // ---- to engine moves, merging per stage ---------------------------------------------------
  const moves: Move[] = [];
  const result: SolveStage[] = [];
  let at = 0;
  for (const st of stages) {
    const seg = simplify(
      p,
      out.slice(at, st.end).map((m) => link.toMove(mvAxis(n, m), mvLayer(n, m), mvQ(m))),
    );
    at = st.end;
    const prev = result.length ? result[result.length - 1] : null;
    if (prev && prev.label === st.label) prev.end += seg.length;
    else
      result.push({
        label: st.label,
        start: moves.length,
        end: moves.length + seg.length,
      });
    moves.push(...seg);
  }
  return { moves, stages: result.filter((x) => x.end > x.start) };
}

// ---- centers ------------------------------------------------------------------------------

function solveCenters(t: Tables, col: Uint8Array, tg: Uint8Array, apply: (m: Mv) => void, check: () => void) {
  const n = t.n;
  let wrong = 0;
  for (const c of t.centers) if (col[c] !== tg[c]) wrong++;
  const G = new Float64Array(n * n);
  const rowS = new Float64Array(n);
  const colS = new Float64Array(n);
  const work = new Uint8Array(col.length);
  type Best = { ratio: number; gain: number; moves: Mv[] } | null;
  // Three-turn lookahead; on 5×5 and up the third turn only closes a conjugate (X Y X').
  const lookahead = n <= 5 ? 3 : 2;
  const conjOnly = n > 4;
  const scratch = new Uint8Array(4 * n * n + 8 * n);
  /** Apply a move to the center stickers of `c` only. */
  const applyC = function applyC(c: Uint8Array, m: Mv) {
    const ids = t.cLayer[Math.floor(m / 4)];
    const d = t.dst[m];
    for (let k = 0; k < ids.length; k++) scratch[k] = c[ids[k]];
    for (let k = 0; k < ids.length; k++) c[d[ids[k]]] = scratch[k];
  };

  /** Best step on colors `c`, each candidate prefixed by `pre` (outer setup turns). */
  const bestStep = function bestStep(c: Uint8Array, pre: Mv[], best: Best, singles: boolean): Best {
    const ok = (i: number) => (c[i] === tg[i] ? 1 : 0);
    const better = function better(gain: number, len: number) {
      if (gain <= 0) return false;
      const ratio = gain / (pre.length + len);
      return !best || ratio > best.ratio + 1e-9 || (Math.abs(ratio - best.ratio) < 1e-9 && gain > best.gain);
    };
    const consider = function consider(gain: number, moves: Mv[]) {
      if (better(gain, moves.length)) best = { ratio: gain / (pre.length + moves.length), gain, moves: [...pre, ...moves] };
    };
    if (singles) {
      // Short sequences of single turns (depth-first, canonical order), scored as they go.
      const path: Mv[] = [];
      const dfs = function dfs(depth: number, gainSoFar: number, prev: Mv) {
        // Third turns only close a conjugate X Y X' (keeps the search small).
        // (4×4: any turn of the first turn's layer, X Y X^k.)
        const only = path.length === 2 ? (conjOnly ? inv(path[0]) : path[0] - (path[0] % 4)) : -1;
        const span = conjOnly ? 1 : 4;
        for (let m = only >= 0 ? only : 0; m < t.dst.length; m++) {
          if (only >= 0 && m >= only + span) break;
          if (m % 4 === 0) continue;
          if (prev >= 0) {
            const pl = Math.floor(prev / 4);
            const ml = Math.floor(m / 4);
            if (pl === ml || (Math.floor(prev / (4 * n)) === Math.floor(m / (4 * n)) && ml < pl)) continue;
          }
          const d = t.dst[m];
          const ids = t.cLayer[Math.floor(m / 4)];
          let gain = 0;
          for (let k = 0; k < ids.length; k++) {
            const i = ids[k];
            gain += (c[i] === tg[d[i]] ? 1 : 0) - (c[d[i]] === tg[d[i]] ? 1 : 0);
          }
          path.push(m);
          if (better(gainSoFar + gain, path.length)) consider(gainSoFar + gain, path.slice());
          if (depth > 1) {
            applyC(c, m);
            dfs(depth - 1, gainSoFar + gain, m);
            applyC(c, inv(m));
          }
          path.pop();
        }
      };
      dfs(lookahead, 0, -1);
    }
    for (const tp of t.ctemps) {
      G.fill(-1e9);
      const e = tp.e;
      let any = false;
      for (let k = 0; k < e.length; k += 5) {
        const p = e[k + 2];
        const q = e[k + 3];
        const r = e[k + 4];
        // q -> p -> r -> q
        const g = (c[q] === tg[p] ? 1 : 0) + (c[p] === tg[r] ? 1 : 0) + (c[r] === tg[q] ? 1 : 0) - ok(p) - ok(q) - ok(r);
        G[e[k] * n + e[k + 1]] = g;
        if (g > 0) any = true;
      }
      if (!any) continue;
      const pick = biclique(G, n, rowS, colS);
      if (!pick) continue;
      if (best && pick.gain / (pre.length + 2 * pick.X.length + 2 * pick.Y.length + 4) < best.ratio) continue;
      const [axisI, , layerI] = tp.I;
      const C = mv(n, axisI, layerI, tp.gamma);
      const A = pick.X.map((x) => mv(n, tp.a, x, tp.alpha));
      const B = pick.Y.map((y) => mv(n, tp.a, y, tp.beta));
      consider(pick.gain, [...A, C, ...B, inv(C), ...A.map(inv), C, ...B.map(inv), inv(C)]);
    }
    return best;
  };
  const outer: Mv[] = [];
  for (let a = 0; a < 3; a++) for (const l of [0, n - 1]) for (let q = 1; q < 4; q++) outer.push(mv(n, a, l, q));
  const applyTo = function applyTo(c: Uint8Array, m: Mv) {
    const d = t.dst[m];
    const ids = t.layerIds[Math.floor(m / 4)];
    const tmp = Array.from(ids, (i) => c[i]);
    ids.forEach((i, k) => (c[d[i]] = tmp[k]));
  };

  for (let guard = 0; wrong > 0 && guard < 10000; guard++) {
    if ((guard & 7) === 0) check();
    let best = bestStep(col, [], null, true);
    if (!best) {
      // Stuck: outer turns never hurt solved center colors, so try one or two as setups.
      for (const depth of [1, 2]) {
        const seqs: Mv[][] = depth === 1 ? outer.map((m) => [m]) : [];
        if (depth === 2)
          for (const a of outer)
            for (const b of outer)
              if (Math.floor(a / (4 * n)) !== Math.floor(b / (4 * n)) || Math.floor(a / 4) !== Math.floor(b / 4))
                if (Math.floor(a / 4) !== Math.floor(b / 4)) seqs.push([a, b]);
        for (const pre of seqs) {
          work.set(col);
          for (const m of pre) applyTo(work, m);
          best = bestStep(work, pre, best, false);
        }
        if (best) break;
      }
    }
    if (!best) throw new Error(`centers got stuck (${wrong} wrong)`);
    for (const m of best.moves) apply(m);
    wrong = 0;
    for (const c of t.centers) if (col[c] !== tg[c]) wrong++;
  }
}

/** Best X × Y block of G (gain per move, cost 2|X| + 2|Y| + 4). */
function biclique(G: Float64Array, n: number, rowS: Float64Array, colS: Float64Array) {
  let best: { X: number[]; Y: number[]; gain: number; ratio: number } | null = null;
  const order = (s: Float64Array) =>
    Array.from({ length: n }, (_, i) => i)
      .filter((i) => s[i] > 0)
      .sort((a, b) => s[b] - s[a]);
  for (let x0 = 0; x0 < n; x0++) {
    let Y: number[] = [];
    for (let y = 0; y < n; y++) if (G[x0 * n + y] > 0) Y.push(y);
    if (!Y.length) continue;
    let X: number[] = [x0];
    for (let it = 0; it < 2; it++) {
      // Rows given Y.
      rowS.fill(0);
      for (let x = 0; x < n; x++) for (const y of Y) rowS[x] += G[x * n + y];
      const xs = order(rowS);
      let acc = 0;
      let bestK = 0;
      let bestR = -1;
      xs.forEach((x, k) => {
        acc += rowS[x];
        const r = acc / (2 * (k + 1) + 2 * Y.length + 4);
        if (r > bestR) {
          bestR = r;
          bestK = k + 1;
        }
      });
      if (!bestK) break;
      X = xs.slice(0, bestK);
      colS.fill(0);
      for (const x of X) for (let y = 0; y < n; y++) colS[y] += G[x * n + y];
      const ys = order(colS);
      acc = 0;
      bestK = 0;
      bestR = -1;
      ys.forEach((y, k) => {
        acc += colS[y];
        const r = acc / (2 * X.length + 2 * (k + 1) + 4);
        if (r > bestR) {
          bestR = r;
          bestK = k + 1;
        }
      });
      if (!bestK) break;
      Y = ys.slice(0, bestK);
    }
    let gain = 0;
    for (const x of X) for (const y of Y) gain += G[x * n + y];
    if (gain <= 0) continue;
    const ratio = gain / (2 * X.length + 2 * Y.length + 4);
    if (!best || ratio > best.ratio) best = { X, Y, gain, ratio };
  }
  return best;
}

// ---- wing parity --------------------------------------------------------------------------

/** Is wing orbit k (positions k and n-1-k along each edge) an odd permutation of its pieces? */
function wingOrbitOdd(t: Tables, id: Int32Array, gridOf: Int32Array, k: number): boolean {
  const n = t.n;
  // Wing positions of the orbit, by their first sticker; and each sticker -> wing index.
  const wingOf = new Map<number, number>();
  let w = 0;
  for (const sl of t.slots) {
    for (const tt of [k, n - 1 - k]) {
      wingOf.set(sl[2 * (tt - 1)], w);
      wingOf.set(sl[2 * (tt - 1) + 1], w);
      w++;
    }
  }
  const perm = new Int32Array(w);
  w = 0;
  for (const sl of t.slots) {
    for (const tt of [k, n - 1 - k]) {
      perm[w++] = wingOf.get(gridOf[id[sl[2 * (tt - 1)]]])!;
    }
  }
  const seen = new Uint8Array(perm.length);
  let parity = 0;
  for (let i = 0; i < perm.length; i++) {
    if (seen[i]) continue;
    let len = 0;
    for (let j = i; !seen[j]; j = perm[j]) {
      seen[j] = 1;
      len++;
    }
    parity ^= (len - 1) & 1;
  }
  return parity === 1;
}

// ---- edge pairing -------------------------------------------------------------------------

/** Wing-level form of a move sequence: wing w goes to wing to[w], flipped if flip[w]. */
interface WingMap {
  from: Int32Array;
  to: Int32Array;
  flip: Uint8Array;
  slots: Int32Array;
}

function wingMap(t: Tables, from: Int32Array, to: Int32Array): WingMap {
  const n = t.n;
  const per = n - 2;
  const f: number[] = [];
  const tt: number[] = [];
  const fl: number[] = [];
  for (let k = 0; k < from.length; k++) {
    const s = t.slotOf[from[k]];
    const i = t.slots[s].indexOf(from[k]);
    if (i & 1) continue; // first sticker of each wing only
    const d = to[k];
    const s2 = t.slotOf[d];
    const j = t.slots[s2].indexOf(d);
    f.push(s * per + i / 2);
    tt.push(s2 * per + (j >> 1));
    fl.push(j & 1);
  }
  const slots = new Set<number>();
  for (const w of [...f, ...tt]) slots.add(Math.floor(w / per));
  return {
    from: Int32Array.from(f),
    to: Int32Array.from(tt),
    flip: Uint8Array.from(fl),
    slots: Int32Array.from(slots),
  };
}

const wingMapCache = new WeakMap<object, WingMap>();
function wmOf(t: Tables, m: { from: Int32Array; to: Int32Array }): WingMap {
  let w = wingMapCache.get(m);
  if (!w) wingMapCache.set(m, (w = wingMap(t, m.from, m.to)));
  return w;
}

function pairEdges(t: Tables, col: Uint8Array, applyAll: (ms: Mv[]) => void, check: () => void): boolean {
  const n = t.n;
  const per = n - 2;
  const nw = 12 * per;
  const full = nw;
  const midT = t.mid;
  const flipKey = (k: number) => ((k & 7) << 3) | (k >> 3);
  // Key of each wing: color on the slot's first face * 8 + color on its second.
  const key = new Uint8Array(nw);
  const readKeys = function readKeys() {
    for (let s = 0; s < 12; s++) {
      const sl = t.slots[s];
      for (let i = 0; i < per; i++) key[s * per + i] = col[sl[2 * i]] * 8 + col[sl[2 * i + 1]];
    }
  };
  const cnt = new Int32Array(64);
  const slotValue = function slotValue(k: Uint8Array, s: number) {
    const o = s * per;
    if (midT >= 0) {
      const m = k[o + midT];
      let v = 0;
      for (let i = 0; i < per; i++) if (k[o + i] === m) v++;
      return v;
    }
    let best = 0;
    for (let i = 0; i < per; i++) if (++cnt[k[o + i]] > best) best = cnt[k[o + i]];
    for (let i = 0; i < per; i++) cnt[k[o + i]] = 0;
    return best;
  };
  const total = function total(k: Uint8Array) {
    let v = 0;
    for (let s = 0; s < 12; s++) v += slotValue(k, s);
    return v;
  };
  readKeys();
  let value = total(key);
  const maps = t.macros.map((M) => wmOf(t, M));
  const setupMaps = t.setups.map((m) => {
    const from: number[] = [];
    const to: number[] = [];
    for (const w of t.wingStickers) {
      const d = t.dst[m][w];
      if (d !== w) {
        from.push(w);
        to.push(d);
      }
    }
    return wingMap(t, Int32Array.from(from), Int32Array.from(to));
  });
  const applyMap = function applyMap(src: Uint8Array, dst: Uint8Array, wm: WingMap) {
    dst.set(src);
    for (let k = 0; k < wm.from.length; k++) dst[wm.to[k]] = wm.flip[k] ? flipKey(src[wm.from[k]]) : src[wm.from[k]];
  };
  const bySlot: number[][] = Array.from({ length: 12 }, () => []);
  maps.forEach((wm, mi) => wm.slots.forEach((sl) => bySlot[sl].push(mi)));
  const mark = new Int32Array(maps.length);
  let stamp = 0;
  const base = new Uint8Array(nw);
  const tmp = new Uint8Array(nw);
  const over = new Uint8Array(nw);
  const bv = new Int32Array(12);
  for (let guard = 0; value < full && guard < 500; guard++) {
    if ((guard & 3) === 0) check();
    let best: { ratio: number; moves: Mv[] } | null = null;
    const evalFrom = function evalFrom(k: Uint8Array, pre: Mv[]) {
      for (let s = 0; s < 12; s++) bv[s] = slotValue(k, s);
      over.set(k);
      // Only a macro that touches an unfinished slot can gain.
      stamp++;
      const cand: number[] = [];
      for (let s = 0; s < 12; s++) {
        if (bv[s] === per) continue;
        for (const mi of bySlot[s]) {
          if (mark[mi] === stamp) continue;
          mark[mi] = stamp;
          cand.push(mi);
        }
      }
      cand.sort((x, y) => x - y);
      for (const mi of cand) {
        const M = t.macros[mi];
        const cost = pre.length + M.moves.length;
        if (best && 8 / cost <= best.ratio) continue;
        const wm = maps[mi];
        for (let q = 0; q < wm.from.length; q++) {
          const x = k[wm.from[q]];
          over[wm.to[q]] = wm.flip[q] ? flipKey(x) : x;
        }
        let gain = 0;
        for (let q = 0; q < wm.slots.length; q++) gain += slotValue(over, wm.slots[q]) - bv[wm.slots[q]];
        for (let q = 0; q < wm.to.length; q++) over[wm.to[q]] = k[wm.to[q]];
        if (gain <= 0) continue;
        const ratio = gain / cost;
        if (!best || ratio > best.ratio) best = { ratio, moves: [...pre, ...M.moves] };
      }
    };
    evalFrom(key, []);
    if (!best) {
      for (let a = 0; a < setupMaps.length && !best; a++) {
        applyMap(key, base, setupMaps[a]);
        evalFrom(base, [t.setups[a]]);
      }
      // (keep the best over all one-turn setups)
    }
    if (!best && n <= 5) {
      // Two-turn setups: take the first frame that gains anything (this is the slow case; on 6×6 and up
      // the wing 3-cycle finish below is quicker).
      for (let a = 0; a < setupMaps.length && !best; a++) {
        applyMap(key, tmp, setupMaps[a]);
        for (let b2 = 0; b2 < setupMaps.length && !best; b2++) {
          if (Math.floor(t.setups[a] / 4) === Math.floor(t.setups[b2] / 4)) continue;
          applyMap(tmp, base, setupMaps[b2]);
          evalFrom(base, [t.setups[a], t.setups[b2]]);
        }
      }
    }
    if (!best) return false;
    applyAll((best as { moves: Mv[] }).moves);
    readKeys();
    value = total(key);
  }
  return value === full;
}

// ---- wing targets + 3-cycles (fallback when pairing is stuck) ------------------------------

/** Kociemba-order faces (U R F D L B) as grid faces. */
const K_FACE = [3, 1, 5, 2, 0, 4];

function finishWings(t: Tables, col: Uint8Array, T: Uint8Array, applyAll: (ms: Mv[]) => void, check: () => void): boolean {
  const n = t.n;
  const nn = n * n;
  const faceOf = (i: number) => Math.floor(i / nn);
  // Per slot, how many wings show each ordered color pair (key = colorA * 8 + colorB).
  const counts = t.slots.map((sl) => {
    const c = new Map<number, number>();
    for (let i = 0; i < sl.length; i += 2) {
      const k = col[sl[i]] * 8 + col[sl[i + 1]];
      c.set(k, (c.get(k) ?? 0) + 1);
    }
    return c;
  });
  const pairOf = (k: number) => {
    const a = k >> 3;
    const b = k & 7;
    return a < b ? a * 8 + b : b * 8 + a;
  };
  // Greedy assignment slot -> key, one key per color pair.
  let assign: number[];
  if (t.mid >= 0) {
    assign = t.slots.map((sl) => col[sl[2 * t.mid]] * 8 + col[sl[2 * t.mid + 1]]);
  } else {
    const valid = new Set<number>();
    t.slots.forEach((sl) => {
      const a = T[faceOf(sl[0])];
      const b = T[faceOf(sl[1])];
      valid.add(pairOf(a * 8 + b));
    });
    const cand: [number, number, number][] = [];
    counts.forEach((c, s) => {
      for (const pr of valid) {
        for (const k of [pr, ((pr & 7) << 3) | (pr >> 3)]) cand.push([c.get(k) ?? 0, s, k]);
      }
    });
    cand.sort((x, y) => y[0] - x[0]);
    assign = new Array(12).fill(-1);
    const used = new Set<number>();
    for (const [, s, k] of cand) {
      if (assign[s] >= 0 || used.has(pairOf(k))) continue;
      assign[s] = k;
      used.add(pairOf(k));
    }
    // Make the reduced cube solvable: try no change, one flip, one swap, flip + swap.
    const solvable = (as: number[]) => {
      const f = reducedFacelets(t, col, T, as);
      try {
        return cubieSolvable(faceletsToCubie(f));
      } catch {
        return false;
      }
    };
    const loss = (as: number[]) => as.reduce((acc, k, s) => acc + (counts[s].get(k) ?? 0), 0);
    const flip = (k: number) => ((k & 7) << 3) | (k >> 3);
    let best: number[] | null = solvable(assign) ? assign : null;
    if (!best) {
      let bestScore = -1;
      const tryIt = (as: number[]) => {
        const sc = loss(as);
        if (sc > bestScore && solvable(as)) {
          bestScore = sc;
          best = as;
        }
      };
      for (let i = 0; i < 12; i++) {
        const a1 = assign.slice();
        a1[i] = flip(a1[i]);
        tryIt(a1);
        for (let j = 0; j < 12; j++) {
          for (let k = j + 1; k < 12; k++) {
            const a2 = assign.slice();
            [a2[j], a2[k]] = [a2[k], a2[j]];
            tryIt(a2);
            const a3 = a1.slice();
            [a3[j], a3[k]] = [a3[k], a3[j]];
            tryIt(a3);
          }
        }
      }
    }
    if (!best) {
      return false;
    }
    assign = best;
  }
  // Target color of every wing sticker.
  const tc = new Int16Array(col.length).fill(-1);
  t.slots.forEach((sl, s) => {
    for (let i = 0; i < sl.length; i += 2) {
      tc[sl[i]] = assign[s] >> 3;
      tc[sl[i + 1]] = assign[s] & 7;
    }
  });
  const wrongWings = () => {
    let w = 0;
    for (const sl of t.slots)
      for (let i = 0; i < sl.length; i += 2) if (col[sl[i]] !== tc[sl[i]] || col[sl[i + 1]] !== tc[sl[i + 1]]) w++;
    return w;
  };
  // Partner sticker of each wing sticker.
  const partner = new Int32Array(col.length).fill(-1);
  for (const sl of t.slots) {
    for (let i = 0; i < sl.length; i += 2) {
      partner[sl[i]] = sl[i + 1];
      partner[sl[i + 1]] = sl[i];
    }
  }
  const work = new Uint8Array(col.length);
  const tf = new Int16Array(col.length);
  const all: Mv[] = [];
  for (let m = 0; m < t.dst.length; m++) if (m % 4) all.push(m);
  // Each cycle as wing moves: [srcA, srcB, dstA, dstB] per wing (dst sticker order = slot order).
  const cyc = t.cycles().map((M) => {
    const w: number[] = [];
    for (let k = 0; k < M.from.length; k++) {
      const to = M.to[k];
      const pt = partner[to];
      if (pt < to) continue;
      const kp = M.to.indexOf(pt);
      w.push(M.from[k], kp >= 0 ? M.from[kp] : pt, to, pt);
    }
    return { M, w: Int32Array.from(w) };
  });
  // Cycles by the wings they move into (first sticker in slot order).
  const byDst = new Map<number, number[]>();
  cyc.forEach(({ w }, ci) => {
    for (let k = 0; k < w.length; k += 4) {
      const d = Math.min(w[k + 2], w[k + 3]);
      if (!byDst.has(d)) byDst.set(d, []);
      byDst.get(d)!.push(ci);
    }
  });
  const firsts: number[] = [];
  for (const sl of t.slots) for (let i = 0; i < sl.length; i += 2) firsts.push(Math.min(sl[i], sl[i + 1]));
  const cmark = new Int32Array(cyc.length);
  let cstamp = 0;
  for (let guard = 0; wrongWings() > 0 && guard < 400; guard++) {
    if ((guard & 3) === 0) check();
    let best: { ratio: number; moves: Mv[] } | null = null;
    // Setups may turn inner slices too: a conjugate of a pure wing 3-cycle is still one.
    for (const depth of [0, 1, 2]) {
      const seqs: Mv[][] = depth === 0 ? [[]] : depth === 1 ? all.map((m) => [m]) : [];
      if (depth === 2) for (const a of all) for (const b of all) if (Math.floor(a / 4) !== Math.floor(b / 4)) seqs.push([a, b]);
      for (const su of seqs) {
        // Two-turn setups are the slow case: stop at the first frame that gains.
        if (depth === 2 && best) break;
        work.set(col);
        for (const m of su) {
          const d = t.dst[m];
          const ids = t.layerIds[Math.floor(m / 4)];
          const tmp = Array.from(ids, (i) => work[i]);
          ids.forEach((i, k) => (work[d[i]] = tmp[k]));
        }
        // Targets stay with positions and the setup is undone after, so in the setup frame the
        // target of position i is the target of where i goes back to.
        for (const i of t.wingStickers) tf[i] = tc[su.length ? setupBack(t, su, i) : i];
        const cost = 2 * su.length + 8;
        if (best && 3 / cost <= best.ratio) continue;
        // Only a cycle moving a wing into a wrong position can gain.
        cstamp++;
        const cand: number[] = [];
        for (const a of firsts) {
          const b = partner[a];
          if (work[a] === tf[a] && work[b] === tf[b]) continue;
          for (const ci of byDst.get(a) ?? []) {
            if (cmark[ci] === cstamp) continue;
            cmark[ci] = cstamp;
            cand.push(ci);
          }
        }
        for (const ci of cand) {
          const { M, w } = cyc[ci];
          let gain = 0;
          for (let k = 0; k < w.length; k += 4) {
            const ta = tf[w[k + 2]];
            const tb = tf[w[k + 3]];
            gain += (work[w[k]] === ta && work[w[k + 1]] === tb ? 1 : 0) - (work[w[k + 2]] === ta && work[w[k + 3]] === tb ? 1 : 0);
          }
          if (gain <= 0) continue;
          const ratio = gain / cost;
          if (!best || ratio > best.ratio) best = { ratio, moves: [...su, ...M.moves, ...su.slice().reverse().map(inv)] };
        }
      }
      if (best) break;
    }
    if (!best) return false;
    applyAll((best as { moves: Mv[] }).moves);
  }
  return true;
}

/** Position that `i` came from... i.e. where position i (after setup `su`) sits before it. */
function setupBack(t: Tables, su: Mv[], i: number): number {
  for (let k = su.length - 1; k >= 0; k--) {
    const d = t.dst[inv(su[k])];
    i = d[i];
  }
  return i;
}

/** 54 facelets of the reduced cube with the given slot keys in place of the wings. */
function reducedFacelets(t: Tables, col: Uint8Array, T: Uint8Array, assign: number[] | null): Uint8Array {
  const n = t.n;
  const f = new Uint8Array(54);
  const name = new Uint8Array(256);
  for (let k = 0; k < 6; k++) name[T[K_FACE[k]]] = k;
  const keyAt = new Map<number, number>();
  if (assign)
    t.slots.forEach((sl, s) => {
      keyAt.set(sl[0], assign[s] >> 3);
      keyAt.set(sl[1], assign[s] & 7);
    });
  __internals.GEOM.forEach((g, i) => {
    const axis = g.nrm.findIndex((v) => v !== 0);
    const edgeAxis = g.pos.findIndex((v, k) => k !== axis && v === 0);
    const isEdge = edgeAxis >= 0 && g.pos.filter((v) => v === 0).length === 1;
    const c = g.pos.map((v, k) => (k === axis ? 0 : v < 0 ? 0 : v > 0 ? n - 1 : 1));
    c[axis] = g.nrm[axis] > 0 ? n - 1 : 0;
    let idx = t.grid.index(axis, g.nrm[axis], c);
    if (isEdge && assign) {
      // The slot's first wing sticker on this face.
      const s = t.slotOf[idx];
      const sl = t.slots[s];
      idx = t.grid.decode(sl[0]).axis === axis && t.grid.decode(sl[0]).sign === g.nrm[axis] ? sl[0] : sl[1];
      f[i] = name[keyAt.get(idx)!];
    } else f[i] = name[col[idx]];
  });
  return f;
}
