/**
 * Macro library: short sequences that move only a few pieces (3-cycles, pairs of twists
 * or flips), built automatically from commutators [A, B] = A B A' B'. A commutator only
 * touches pieces near where A and B overlap, so when A disturbs exactly one piece in
 * B's layer the result is a pure 3-cycle or twist. Macros are indexed by the position
 * moves they make so the solver can look up "something that carries position a to b".
 * Every commutator is an even permutation on every orbit, so macros never change parity.
 */
import { invertMove, invertMoves, makeRng, simplify } from '../../engine/state';
import type { Move, Puzzle } from '../../engine/types';
import { analyze, type Analysis } from './pieces';

export interface Macro {
  moves: Move[];
  /** Moved positions and where each goes (from[i] → to[i]). */
  from: Int32Array;
  to: Int32Array;
  /** Number of pieces moved. */
  pieces: number;
}

export interface MacroLibrary {
  macros: Macro[];
  /** key from * n + to → macro ids that carry position `from` to `to`. */
  index: Map<number, number[]>;
  /** Short setup sequences (deduplicated by effect) and their perms, shortest first. */
  setups: { moves: Move[]; perm: Int32Array; inv: Int32Array }[];
  ms: number;
}

const cache = new WeakMap<Puzzle, MacroLibrary>();

export function macroLibrary(p: Puzzle): MacroLibrary {
  let lib = cache.get(p);
  if (!lib) {
    lib = buildLibrary(analyze(p));
    cache.set(p, lib);
  }
  return lib;
}

/** Max pieces a macro may move. */
const MAX_PIECES = 3;

interface Seq {
  moves: Move[];
  perm: Int32Array;
}

function permOf(an: Analysis, moves: Move[]): Int32Array {
  const n = an.n;
  let cur = new Int32Array(n).map((_, i) => i);
  for (const m of moves) {
    const mp = an.movePerm[moveIndex(an, m)];
    const next = new Int32Array(n);
    for (let i = 0; i < n; i++) next[i] = mp[cur[i]];
    cur = next;
  }
  return cur;
}

const moveIdxCache = new WeakMap<Analysis, Map<number, number>>();
export function moveIndex(an: Analysis, m: Move): number {
  let map = moveIdxCache.get(an);
  if (!map) {
    map = new Map();
    an.moves.forEach((mv, i) => map!.set(mv.grip * 64 + mv.amount, i));
    moveIdxCache.set(an, map);
  }
  return map.get(m.grip * 64 + m.amount)!;
}

function inverse(perm: Int32Array): Int32Array {
  const out = new Int32Array(perm.length);
  for (let i = 0; i < perm.length; i++) out[perm[i]] = i;
  return out;
}

function buildLibrary(an: Analysis): MacroLibrary {
  const t0 = performance.now();
  const p = an.p;
  const n = an.n;
  const pieceOf = p.stickers.map((s) => s.piece);
  const axes = new Int32Array(p.grips.length);
  {
    const reps: number[] = [];
    p.grips.forEach((g, i) => {
      let k = reps.findIndex((r) => Math.abs(dotN(p.grips[r].normal, g.normal)) > 1 - 1e-6);
      if (k < 0) {
        k = reps.length;
        reps.push(i);
      }
      axes[i] = k;
    });
  }
  const big = p.grips.length > 20;
  // Faces and true middle slices: enough for twists and flips of corners and middle edges.
  const outer = (g: number) => p.grips[g].hi === Infinity || (p.grips[g].lo < 0 && p.grips[g].hi > 0);

  // --- A candidates ---------------------------------------------------------------
  const As: Seq[] = [];
  const seenA = new Set<string>();
  const addA = (moves: Move[]) => {
    const s = simplify(p, moves);
    if (!s.length) return;
    const perm = permOf(an, s);
    const k = hashPerm(perm);
    if (seenA.has(k)) return;
    seenA.add(k);
    As.push({ moves: s, perm });
  };
  const M = an.moves;
  for (const x of M) addA([x]);
  for (const x of M)
    for (const y of M) {
      if (axes[x.grip] === axes[y.grip]) continue;
      addA([x, y, invertMove(p, x)]);
      if (!big) addA([x, y]);
    }
  // Powers of short two-grip words, e.g. (R' D' R D)^2, (R U)^k: twists and flips in place.
  for (let g1 = 0; g1 < p.grips.length; g1++)
    for (let g2 = 0; g2 < p.grips.length; g2++) {
      if (g1 === g2 || axes[g1] === axes[g2]) continue;
      if (big && !(outer(g1) && outer(g2))) continue;
      const o1 = p.grips[g1].order;
      const o2 = p.grips[g2].order;
      for (let a = 1; a < o1; a++)
        for (let b = 1; b < o2; b++) {
          const words: Move[][] = [
            [{ grip: g1, amount: a }, { grip: g2, amount: b }],
            [
              { grip: g1, amount: a },
              { grip: g2, amount: b },
              { grip: g1, amount: o1 - a },
              { grip: g2, amount: o2 - b },
            ],
          ];
          for (const w of words) {
            for (let k = 2; k <= 6; k++) {
              const seq: Move[] = [];
              for (let r = 0; r < k; r++) seq.push(...w);
              addA(seq);
            }
          }
        }
    }

  // --- commutators ------------------------------------------------------------------
  const macros: Macro[] = [];
  const seenM = new Map<string, number>();
  const cand = new Int32Array(2 * n);
  const mark = new Int32Array(n).fill(-1);
  const movedFrom = new Int32Array(n);
  const movedTo = new Int32Array(n);
  const pieceMark = new Int32Array(p.pieces.length).fill(-1);
  let stamp = 0;
  const maxStickers = Math.max(...p.pieces.map((pc) => pc.stickers.length));
  const commutators = (As: Seq[], Bs: Seq[], maxPieces: number) => {
    const maxMoved = maxPieces * maxStickers;
    const Binv = Bs.map((b) => inverse(b.perm));
    const suppB = Bs.map((b) => {
      const out: number[] = [];
      for (let i = 0; i < n; i++) if (b.perm[i] !== i) out.push(i);
      return out;
    });
    for (const A of As) {
      const Ap = A.perm;
      const Ai = inverse(Ap);
      for (let bi = 0; bi < Bs.length; bi++) {
        const B = Bs[bi];
        const Bp = B.perm;
        const Bi = Binv[bi];
        if (A.moves.length === 1 && B.moves.length === 1 && axes[A.moves[0].grip] === axes[B.moves[0].grip]) continue;
        stamp++;
        let nc = 0;
        for (const y of suppB[bi]) {
          if (mark[y] !== stamp) {
            mark[y] = stamp;
            cand[nc++] = y;
          }
          const x = Ai[y];
          if (mark[x] !== stamp) {
            mark[x] = stamp;
            cand[nc++] = x;
          }
        }
        let nm = 0;
        let np = 0;
        let ok = true;
        for (let k = 0; k < nc; k++) {
          const x = cand[k];
          const dest = Bi[Ai[Bp[Ap[x]]]];
          if (dest === x) continue;
          if (nm >= maxMoved) {
            ok = false;
            break;
          }
          movedFrom[nm] = x;
          movedTo[nm] = dest;
          nm++;
          const pc = pieceOf[x];
          if (pieceMark[pc] !== stamp) {
            pieceMark[pc] = stamp;
            if (++np > maxPieces) {
              ok = false;
              break;
            }
          }
        }
        if (!ok || nm === 0) continue;
        const moves = simplify(p, [...A.moves, ...B.moves, ...invertMoves(p, A.moves), ...invertMoves(p, B.moves)]);
        if (!moves.length) continue;
        addMacro(movedFrom.slice(0, nm), movedTo.slice(0, nm), np, moves);
        addMacro(movedTo.slice(0, nm), movedFrom.slice(0, nm), np, invertMoves(p, moves));
      }
    }
  };
  const singles: Seq[] = M.map((m) => ({ moves: [m], perm: an.movePerm[moveIndex(an, m)] }));
  commutators(As, singles, MAX_PIECES);

  // Puzzles with few moves (cuboids with half-turn faces) may have orbits that no short
  // 3-cycle reaches. Search wider there and also keep 4-piece effects (double swaps).
  const covered = new Set<number>();
  for (const m of macros) for (const x of m.from) covered.add(an.pieceOrbit[pieceOf[x]]);
  const missing = an.orbits.some((o, id) => o.length >= 3 && !covered.has(id));
  if ((missing || p.def.family === 'cuboid') && M.length <= 24) {
    const all: Seq[] = [];
    let frontier: Move[][] = [[]];
    for (let d = 1; d <= 3; d++) {
      const next: Move[][] = [];
      for (const sq of frontier)
        for (const m of M) {
          if (sq.length && sq[sq.length - 1].grip === m.grip) continue;
          next.push([...sq, m]);
        }
      for (const sq of next) all.push({ moves: sq, perm: permOf(an, sq) });
      frontier = next;
    }
    commutators(all, all.filter((x) => x.moves.length <= (M.length <= 12 ? 2 : 1)), 4);
    powers();
  }

  /**
   * Powers of random short words: if W moves one orbit in a 3-cycle and everything else
   * in cycles of length 2 or 4, W^4 is a pure 3-cycle. Finds the few pure moves that
   * half-turn-only cuboids allow, where commutators of short words come up empty.
   */
  function powers() {
    const rng = makeRng(12345);
    const cur = new Int32Array(n);
    const pw = new Int32Array(n);
    for (let trial = 0; trial < 20000; trial++) {
      const len = 2 + Math.floor(rng() * 6);
      const w: Move[] = [];
      while (w.length < len) {
        const m = M[Math.floor(rng() * M.length)];
        if (w.length && w[w.length - 1].grip === m.grip) continue;
        w.push(m);
      }
      const wp = permOf(an, w);
      // Order of W.
      let order = 1;
      const seen = new Uint8Array(n);
      for (let i = 0; i < n; i++) {
        if (seen[i]) continue;
        let l = 0;
        for (let x = i; !seen[x]; x = wp[x]) {
          seen[x] = 1;
          l++;
        }
        order = lcm(order, l);
      }
      if (order > 60) continue;
      for (let i = 0; i < n; i++) cur[i] = i;
      for (let k = 1; k < order; k++) {
        for (let i = 0; i < n; i++) pw[i] = wp[cur[i]];
        cur.set(pw);
        if (order % k !== 0 || k * len > 40) continue;
        stamp++;
        let nm = 0;
        let np = 0;
        let ok = true;
        for (let x = 0; x < n && ok; x++) {
          if (cur[x] === x) continue;
          movedFrom[nm] = x;
          movedTo[nm] = cur[x];
          nm++;
          const pc = pieceOf[x];
          if (pieceMark[pc] !== stamp) {
            pieceMark[pc] = stamp;
            if (++np > 4) ok = false;
          }
        }
        if (!ok || nm === 0) continue;
        const moves: Move[] = [];
        for (let r = 0; r < k; r++) moves.push(...w);
        const sm = simplify(p, moves);
        addMacro(movedFrom.slice(0, nm), movedTo.slice(0, nm), np, sm);
        addMacro(movedTo.slice(0, nm), movedFrom.slice(0, nm), np, invertMoves(p, sm));
      }
    }
  }

  /**
   * Two 3-cycles on the same three pieces can combine into a pure twist or flip of two
   * pieces. Commutators alone miss some of these (e.g. Megaminx edge flips).
   */
  function addPairProducts() {
    const groups = new Map<string, number[]>();
    macros.forEach((m, id) => {
      if (m.pieces !== 3) return;
      const k = [...new Set(Array.from(m.from, (x) => pieceOf[x]))].sort((a, b) => a - b).join(',');
      let g = groups.get(k);
      if (!g) groups.set(k, (g = []));
      if (g.length < 12) g.push(id);
    });
    const have = new Set<string>();
    for (const m of macros) if (m.pieces === 2) have.add(orbitKey(m));
    const found = new Map<string, number>();
    for (const ids of groups.values()) {
      for (const i of ids)
        for (const j of ids) {
          const a = macros[i];
          const b = macros[j];
          const map = new Map<number, number>();
          for (let k = 0; k < a.from.length; k++) map.set(a.from[k], a.to[k]);
          const bm = new Map<number, number>();
          for (let k = 0; k < b.from.length; k++) bm.set(b.from[k], b.to[k]);
          const keys = new Set([...map.keys(), ...bm.keys()]);
          const from: number[] = [];
          const to: number[] = [];
          const pcs = new Set<number>();
          for (const x of keys) {
            const y1 = map.get(x) ?? x;
            const y2 = bm.get(y1) ?? y1;
            if (y2 !== x) {
              from.push(x);
              to.push(y2);
              pcs.add(pieceOf[x]);
            }
          }
          if (pcs.size !== 2) continue;
          // Pure in place: every moved sticker stays on its piece.
          if (from.some((x, k) => pieceOf[x] !== pieceOf[to[k]])) continue;
          const tmp: Macro = { moves: [], from: Int32Array.from(from), to: Int32Array.from(to), pieces: 2 };
          const ok = orbitKey(tmp);
          if (have.has(ok)) continue;
          const len = a.moves.length + b.moves.length;
          if ((found.get(ok) ?? 0) > 40) continue;
          found.set(ok, (found.get(ok) ?? 0) + 1);
          addMacro(tmp.from, tmp.to, 2, simplify(p, [...a.moves, ...b.moves]));
          void len;
        }
    }
  }

  function orbitKey(m: Macro) {
    return String(an.pieceOrbit[pieceOf[m.from[0]]]);
  }

  function addMacro(from: Int32Array, to: Int32Array, pieces: number, moves: Move[]) {
    const order = Array.from(from.keys()).sort((a, b) => from[a] - from[b]);
    const f = Int32Array.from(order, (i) => from[i]);
    const t = Int32Array.from(order, (i) => to[i]);
    const key = `${f.join(',')}>${t.join(',')}`;
    const prev = seenM.get(key);
    if (prev !== undefined) {
      if (macros[prev].moves.length > moves.length) macros[prev].moves = moves;
      return;
    }
    seenM.set(key, macros.length);
    macros.push({ moves, from: f, to: t, pieces });
  }

  addPairProducts();
  macros.sort((a, b) => a.moves.length - b.moves.length);
  const index = new Map<number, number[]>();
  macros.forEach((m, id) => {
    for (let i = 0; i < m.from.length; i++) {
      const k = m.from[i] * n + m.to[i];
      let l = index.get(k);
      if (!l) index.set(k, (l = []));
      l.push(id);
    }
  });

  return { macros, index, setups: buildSetups(an, axes), ms: performance.now() - t0 };
}

function buildSetups(an: Analysis, axes: Int32Array) {
  const p = an.p;
  const id = new Int32Array(an.n).map((_, i) => i);
  const out: { moves: Move[]; perm: Int32Array; inv: Int32Array }[] = [{ moves: [], perm: id, inv: id }];
  const seen = new Set([hashPerm(id)]);
  const depth = an.moves.length <= 24 ? 3 : 2;
  let frontier = [out[0]];
  for (let d = 1; d <= depth; d++) {
    const next: typeof out = [];
    for (const s of frontier) {
      const last = s.moves.length ? s.moves[s.moves.length - 1].grip : -1;
      an.moves.forEach((m, mi) => {
        if (m.grip === last) return;
        if (last >= 0 && axes[m.grip] === axes[last] && m.grip < last) return;
        const mp = an.movePerm[mi];
        const perm = new Int32Array(an.n);
        for (let i = 0; i < an.n; i++) perm[i] = mp[s.perm[i]];
        const k = hashPerm(perm);
        if (seen.has(k)) return;
        seen.add(k);
        next.push({ moves: [...s.moves, m], perm, inv: inverse(perm) });
      });
    }
    out.push(...next);
    frontier = next;
  }
  void p;
  return out;
}

function dotN(a: number[], b: number[]) {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function hashPerm(perm: Int32Array): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x12345678;
  for (let i = 0; i < perm.length; i++) {
    h1 = Math.imul(h1 ^ perm[i], 16777619);
    h2 = Math.imul(h2 ^ (perm[i] + i * 7919), 0x5bd1e995);
    h2 ^= h2 >>> 13;
  }
  return `${h1 >>> 0}:${h2 >>> 0}`;
}

function lcm(a: number, b: number): number {
  const g = (x: number, y: number): number => (y ? g(y, x % y) : x);
  return (a / g(a, b)) * b;
}
