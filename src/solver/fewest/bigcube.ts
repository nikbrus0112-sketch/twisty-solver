/**
 * Big cubes (N ≥ 4): once a solve has reduced the cube (centers solved, edges paired, no
 * parity left), it behaves like a 3×3×3 turned by its outer faces, so the rest can be
 * replaced by a two-phase solve.
 */
import {
  type Move,
  type Puzzle,
  type State,
  applyMoveInPlace,
  dist,
  gripAxes,
  gripPerm,
  parseMoves,
  simplify,
  makeShape,
} from '../../engine';
import { solvable3, solveKociemba } from './kociemba';
import { pieceModel } from './model';

interface Mapping {
  p3: Puzzle;
  /** Big sticker position -> 3×3 position it belongs to. */
  to3: Int32Array;
  /** 3×3 position -> a representative big sticker position. */
  rep: Int32Array;
  /** 3×3 face move grips -> big cube grip with the same name. */
  grip3to: Map<number, number>;
}

const mapCache = new WeakMap<Puzzle, Mapping>();

function mapping(p: Puzzle): Mapping {
  const hit = mapCache.get(p);
  if (hit) return hit;
  const p3 = makeShape('cube-3');
  const n = p.def.dims![0];
  // Outer layer -> ±1, surface -> ±1.5, everything inside -> 0.
  const region = (v: number) =>
    Math.abs(Math.abs(v) - n / 2) < 1e-6 ? Math.sign(v) * 1.5 : Math.abs(v) > n / 2 - 1 ? Math.sign(v) : 0;
  const to3 = Int32Array.from(p.stickers, (s) => {
    const c = s.center.map(region);
    const t = p3.stickers.find((x) => x.face === s.face && dist(x.center, c as never) < 1e-6);
    if (!t) throw new Error('big cube mapping failed');
    return t.id;
  });
  const rep = new Int32Array(p3.stickers.length).fill(-1);
  to3.forEach((j, q) => {
    if (rep[j] < 0) rep[j] = q;
  });
  const grip3to = new Map<number, number>();
  for (const name of ['R', 'L', 'U', 'D', 'F', 'B']) grip3to.set(p3.gripByName.get(name)!, p.gripByName.get(name)!);
  const m = { p3, to3, rep, grip3to };
  mapCache.set(p, m);
  return m;
}

/** The equivalent 3×3×3 state if `s` is reduced, else null. */
export function reducedTo3(p: Puzzle, s: State): State | null {
  const m = mapping(p);
  const col = (q: number) => p.stickers[s[q]].color;
  for (let q = 0; q < s.length; q++) if (col(q) !== col(m.rep[m.to3[q]])) return null;
  const p3 = m.p3;
  const model = pieceModel(p3);
  const col3 = Int32Array.from(p3.stickers, (_, j) => col(m.rep[j]));
  const homeCol = model.slots.map((sl) => sl.map((j) => p3.stickers[j].color));
  const used = new Uint8Array(model.slots.length);
  const s3 = new Uint16Array(p3.stickers.length);
  for (let P = 0; P < model.slots.length; P++) {
    const sl = model.slots[P];
    const k = sl.length;
    let found = false;
    for (let X = 0; X < model.slots.length && !found; X++) {
      if (used[X] || model.slots[X].length !== k) continue;
      for (let o = 0; o < k && !found; o++) {
        let ok = true;
        for (let i = 0; i < k && ok; i++) ok = col3[sl[(i + o) % k]] === homeCol[X][i];
        if (!ok) continue;
        for (let i = 0; i < k; i++) s3[sl[(i + o) % k]] = model.slots[X][i];
        used[X] = 1;
        found = true;
      }
    }
    if (!found) return null;
  }
  return s3;
}

/**
 * Replace everything after the first reduced, parity-free point of `moves` (a solution of
 * `s`) with a two-phase solve. Returns null if that does not make it shorter.
 */
export function finishWithTwoPhase(
  p: Puzzle,
  s: State,
  moves: Move[],
  check?: () => void,
): { cut: number; tail: Move[] } | null {
  const m = mapping(p);
  const cur = s.slice() as State;
  const tmp = new Uint16Array(s.length);
  for (let i = 0; i <= moves.length; i++) {
    if (i > 0) applyMoveInPlace(p, cur, moves[i - 1], tmp);
    if ((i & 15) === 0) check?.();
    const s3 = reducedTo3(p, cur);
    if (!s3 || !solvable3(m.p3, s3)) continue;
    const sol = solveKociemba(m.p3, s3, { target: 20, budgetMs: 250, check });
    const tail = sol.map((mv) => ({ grip: m.grip3to.get(mv.grip)!, amount: mv.amount }));
    return i + tail.length < moves.length ? { cut: i, tail } : null;
  }
  return null;
}

// ---- reduction: pair the edges after the centers, then two-phase ---------------------

interface PairingTables {
  /** Edge groups: per 3×3 edge piece, its big positions on each of its two faces, and per edge piece its (a, b) positions. */
  groups: { a: number[]; b: number[]; pieces: [number, number][]; flat: Int32Array; midge: number }[];
  /** Big position -> group index (-1 if not an edge position). */
  groupOf: Int32Array;
  /** Outer face moves (18) and short setup sequences of them, deduplicated. */
  setups: { moves: Move[]; perm: Int32Array }[];
  /** Centre-preserving conjugates s W s' (s inner turn, W outer moves). */
  macros: { moves: Move[]; inv: Int32Array; groups: number[]; key: string }[];
  longMacros: () => PairingTables['macros'];
}

const pairCache = new WeakMap<Puzzle, PairingTables>();

function composePerm(a: Int32Array, b: Int32Array): Int32Array {
  // a then b
  const out = new Int32Array(a.length);
  for (let i = 0; i < a.length; i++) out[i] = b[a[i]];
  return out;
}

function seqPerm(p: Puzzle, moves: Move[]): Int32Array {
  let cur: Int32Array = new Int32Array(p.stickers.length).map((_, i) => i);
  for (const m of moves) cur = composePerm(cur, gripPerm(p, m.grip, m.amount));
  return cur;
}

function pairingTables(p: Puzzle): PairingTables {
  const hit = pairCache.get(p);
  if (hit) return hit;
  const m = mapping(p);
  const model3 = pieceModel(m.p3);
  const edges3 = model3.slots.filter((sl) => sl.length === 2);
  const groupOf = new Int32Array(p.stickers.length).fill(-1);
  const groups = edges3.map(([ja, jb], gi) => {
    const a: number[] = [];
    const b: number[] = [];
    m.to3.forEach((j, q) => {
      if (j === ja) a.push(q);
      if (j === jb) b.push(q);
    });
    for (const q of [...a, ...b]) groupOf[q] = gi;
    const pieces: [number, number][] = a.map((qa) => {
      const pc = p.pieces[p.stickers[qa].piece].stickers;
      return [qa, pc.find((x) => x !== qa)!];
    });
    // Odd cubes: the middle edge piece decides which colors the group gets.
    const mid = pieces.findIndex(([qa]) => {
      const c = p.stickers[qa].center;
      const along = [0, 1, 2].find((ax) => new Set(a.map((q) => p.stickers[q].center[ax].toFixed(3))).size > 1);
      return along !== undefined && Math.abs(c[along]) < 1e-6;
    });
    return { a, b, pieces, flat: Int32Array.from(pieces.flat()), midge: mid };
  });
  const outerNames = ['R', 'L', 'U', 'D', 'F', 'B'];
  const outer: Move[] = [];
  for (const n of outerNames) for (let a = 1; a <= 3; a++) outer.push({ grip: p.gripByName.get(n)!, amount: a });
  const inner: Move[] = [];
  p.grips.forEach((g) => {
    if (outerNames.includes(g.name)) return;
    for (let a = 1; a < g.order; a++) inner.push({ grip: g.index, amount: a });
  });
  const axes = gripAxes(p);
  // Outer sequences up to length L, canonical (no same grip twice, opposite faces ordered).
  const outerSeqs = (L: number): Move[][] => {
    const out: Move[][] = [[]];
    let layer: Move[][] = [[]];
    for (let d = 0; d < L; d++) {
      const next: Move[][] = [];
      for (const s of layer) {
        const last = s[s.length - 1];
        for (const mv of outer) {
          if (last && (last.grip === mv.grip || (axes[last.grip] === axes[mv.grip] && mv.grip < last.grip))) continue;
          next.push([...s, mv]);
        }
      }
      out.push(...next);
      layer = next;
    }
    return out;
  };
  const setups: PairingTables['setups'] = [];
  const seenSetup = new Set<string>();
  for (const s of outerSeqs(2)) {
    const perm = seqPerm(p, s);
    // Only the edge positions matter for pairing.
    const key = Array.from(perm.filter((_, i) => groupOf[i] >= 0)).join(',');
    if (seenSetup.has(key)) continue;
    seenSetup.add(key);
    setups.push({ moves: s, perm });
  }
  const macros = makeMacros(p, inner, outerSeqs(3).filter((w) => w.length > 0), groupOf, new Set());
  // Longer ones, only used when the short ones are stuck (last edges).
  const three = ['R', 'U', 'F'].flatMap((nm) => [1, 2, 3].map((a) => ({ grip: p.gripByName.get(nm)!, amount: a })));
  const longW: Move[][] = [];
  const grow = (seq: Move[]) => {
    if (seq.length >= 4) longW.push(seq);
    if (seq.length === 5) return;
    for (const mv of three) if (!seq.length || seq[seq.length - 1].grip !== mv.grip) grow([...seq, mv]);
  };
  grow([]);
  let long: PairingTables['macros'] | null = null;
  const seen = new Set(macros.map((mm) => mm.key));
  const t: PairingTables = {
    groups,
    groupOf,
    setups,
    macros,
    longMacros: () =>
      (long ??= [
        ...makeMacros(p, inner.filter((mv) => isNear(p, mv.grip) && /U|D|E/.test(p.grips[mv.grip].name)), longW, groupOf, seen),
      ]),
  };
  pairCache.set(p, t);
  return t;
}

/** Inner slice next to an outer face (2R, 2U, ...). */
function isNear(p: Puzzle, grip: number): boolean {
  return /^2[RLUDFB]$/.test(p.grips[grip].name) || ['M', 'E', 'S'].includes(p.grips[grip].name);
}

function makeMacros(p: Puzzle, inner: Move[], Ws: Move[][], groupOf: Int32Array, seenMacro: Set<string>): PairingTables['macros'] {
  const centerPos = p.stickers.filter((st) => p.pieces[st.piece].stickers.length === 1).map((st) => st.id);
  const macros: PairingTables['macros'] = [];
  const n = p.stickers.length;
  const wPerms = Ws.map((w) => seqPerm(p, w));
  // With no inner turns given, Ws are taken as whole macros.
  for (const s of inner.length ? inner : [null]) {
    const sp = s ? gripPerm(p, s.grip, s.amount) : new Int32Array(n).map((_, i) => i);
    const spInv = s ? gripPerm(p, s.grip, p.grips[s.grip].order - s.amount) : sp;
    for (let wi = 0; wi < Ws.length; wi++) {
      const w = Ws[wi];
      // s W s' must touch the slice the outer moves turn, or it is the identity.
      const perm = composePerm(composePerm(sp, wPerms[wi]), spInv);
      let ok = true;
      for (const x of centerPos) {
        if (p.stickers[perm[x]].face !== p.stickers[x].face) {
          ok = false;
          break;
        }
      }
      if (!ok) continue;
      const touched = new Set<number>();
      let key = '';
      for (let i = 0; i < n; i++) {
        if (groupOf[i] >= 0 && perm[i] !== i) {
          touched.add(groupOf[i]);
          touched.add(groupOf[perm[i]]);
          key += `${i}:${perm[i]},`;
        }
      }
      if (!touched.size || seenMacro.has(key)) continue;
      seenMacro.add(key);
      const inv = new Int32Array(n);
      for (let i = 0; i < n; i++) inv[perm[i]] = i;
      const moves = s ? [s, ...w, { grip: s.grip, amount: p.grips[s.grip].order - s.amount }] : w;
      macros.push({ moves, inv, groups: [...touched], key });
    }
  }
  macros.sort((x, y) => x.moves.length - y.moves.length);
  return macros;
}

/** Size of the largest set of edge pieces in the group that agree (= group size when paired). */
const groupIndexCache = new WeakMap<object, number[][]>();

/** For each group, the indices (ascending, so shortest first) of macros that touch it. */
function byGroup(macros: PairingTables['macros'], nGroups: number): number[][] {
  let idx = groupIndexCache.get(macros);
  if (!idx) {
    idx = Array.from({ length: nGroups }, () => [] as number[]);
    macros.forEach((m, k) => {
      for (const g of m.groups) idx![g].push(k);
    });
    groupIndexCache.set(macros, idx);
  }
  return idx;
}

const valueScratch = new Int32Array(256);

/**
 * Size of the largest set of edge pieces in the group that agree (= group size when
 * paired); on odd cubes, the pieces that agree with the middle edge. Colors are read as
 * col[inv[q]] (inv null: col[q]).
 */
function groupValue(g: { flat: Int32Array; midge: number }, col: Uint8Array, inv: Int32Array | null): number {
  const f = g.flat;
  const n = f.length;
  if (g.midge >= 0) {
    const ma = f[2 * g.midge];
    const mb = f[2 * g.midge + 1];
    const ca = col[inv ? inv[ma] : ma];
    const cb = col[inv ? inv[mb] : mb];
    let v = 0;
    for (let i = 0; i < n; i += 2) {
      if (col[inv ? inv[f[i]] : f[i]] === ca && col[inv ? inv[f[i + 1]] : f[i + 1]] === cb) v++;
    }
    return v;
  }
  let best = 0;
  for (let i = 0; i < n; i += 2) {
    const k = col[inv ? inv[f[i]] : f[i]] * 16 + col[inv ? inv[f[i + 1]] : f[i + 1]];
    const c = ++valueScratch[k];
    if (c > best) best = c;
  }
  for (let i = 0; i < n; i += 2) valueScratch[col[inv ? inv[f[i]] : f[i]] * 16 + col[inv ? inv[f[i + 1]] : f[i + 1]]] = 0;
  return best;
}

/**
 * Pair every edge group of a cube whose centers are solved, using outer setup moves and
 * centre-preserving slice conjugates. Returns the moves, or null if it gets stuck.
 */
export function pairEdges(p: Puzzle, s: State, check?: () => void, budgetMs = 3000): Move[] | null {
  const t0 = performance.now();
  const t = pairingTables(p);
  const col = Uint8Array.from(s, (id) => p.stickers[id].color);
  const out: Move[] = [];
  const full = t.groups.reduce((acc, g) => acc + g.pieces.length, 0);
  const total = (c: Uint8Array) => t.groups.reduce((acc, g) => acc + groupValue(g, c, null), 0);
  let value = total(col);
  let kicks = 0;
  for (let guard = 0; value < full && guard < 80; guard++) {
    check?.();
    let best: { moves: Move[]; score: number } | null = null;
    // Short macros with up to one setup move; if stuck, long ones with one, then two.
    for (const [lib, maxSetup] of [[t.macros, 1], [null, 1], [null, 2]] as const) {
      const macros = lib ?? t.longMacros();
      for (const S of t.setups) {
        if (S.moves.length > maxSetup) break;
        if (performance.now() - t0 > budgetMs) return null;
        const cs = new Uint8Array(col.length);
        for (let i = 0; i < col.length; i++) cs[S.perm[i]] = col[i];
        const before = t.groups.map((g) => groupValue(g, cs, null));
        // Only a macro touching an unfinished group can gain anything.
        const idx = byGroup(macros, t.groups.length);
        const cand = new Set<number>();
        before.forEach((v, gi) => {
          if (v < t.groups[gi].pieces.length) for (const k of idx[gi]) cand.add(k);
        });
        const order = [...cand].sort((x, y) => x - y);
        for (const k of order) {
          const M = macros[k];
          const len = S.moves.length + M.moves.length;
          if (best && len >= best.score * 3) break;
          let gain = 0;
          for (const gi of M.groups) gain += groupValue(t.groups[gi], cs, M.inv) - before[gi];
          if (gain <= 0) continue;
          const score = len / gain;
          if (!best || score < best.score) best = { moves: [...S.moves, ...M.moves], score };
        }
      }
      if (best) break;
    }
    if (!best) {
      // Stuck on an odd wing permutation: flip one edge group's wings and go on.
      // Bring an unpaired group to UF and flip its wings with the parity algorithm.
      if (kicks++ >= 2) return null;
      const uf = t.groups.findIndex((g) => {
        const faces = new Set([...g.a, ...g.b].map((q) => p.stickers[q].face));
        return faces.has(0) && faces.has(2);
      });
      const S = t.setups.find((S) => {
        const cs = new Uint8Array(col.length);
        for (let i = 0; i < col.length; i++) cs[S.perm[i]] = col[i];
        return groupValue(t.groups[uf], cs, null) < t.groups[uf].pieces.length;
      });
      if (!S) return null;
      best = { moves: [...S.moves, ...parityAlgs(p)[0].oll], score: 0 };
    }
    for (const mv of best.moves) {
      const perm = gripPerm(p, mv.grip, mv.amount);
      const nc = new Uint8Array(col.length);
      for (let i = 0; i < col.length; i++) nc[perm[i]] = col[i];
      col.set(nc);
    }
    out.push(...best.moves);
    value = total(col);
  }
  return value === full ? simplify(p, out) : null;
}
export const __pairingTables = pairingTables;

/**
 * Parity algorithms for each inner depth k (r = kR, l = kL): `oll` flips the wings of the
 * UF edge group (4×4 OLL parity, 5×5 edge parity), `pll` swaps the UF and UB groups (even
 * cubes). Both keep the centers.
 */
export function parityAlgs(p: Puzzle): { oll: Move[]; pll: Move[] | null }[] {
  const n = p.def.dims![0];
  const out: { oll: Move[]; pll: Move[] | null }[] = [];
  for (let k = 2; k <= Math.floor(n / 2); k++) {
    const r = `${k}R`;
    const l = `${k}L`;
    const oll = parseMoves(p, `${r}2 B2 U2 ${l} U2 ${r}' U2 ${r} U2 F2 ${r} F2 ${l}' B2 ${r}2`);
    const pll = n % 2 === 0 ? parseMoves(p, `${r}2 U2 ${r}2 U2 ${k}U2 ${r}2 U2 ${k}U2`) : null;
    out.push({ oll, pll });
  }
  return out;
}

/**
 * Reduction solve of a big cube whose centers get solved by `centers` (a prefix of moves):
 * pair the edges, fix parity if needed, then two-phase. Returns labeled moves or null.
 */
export function reductionSolve(
  p: Puzzle,
  s: State,
  centers: Move[],
  check?: () => void,
  pairBudgetMs = 3000,
): { moves: Move[]; stages: { label: string; start: number; end: number }[] } | null {
  const m = mapping(p);
  const afterCenters = applyMovesTo(p, s, centers);
  const pairing = pairEdges(p, afterCenters, check, pairBudgetMs);
  if (!pairing) return null;
  const paired = applyMovesTo(p, afterCenters, pairing);
  // Parity: try no fix, then each parity algorithm and pairs of them.
  const algs = parityAlgs(p).flatMap((a) => (a.pll ? [a.oll, a.pll] : [a.oll]));
  const fixes: Move[][] = [[]];
  for (let i = 0; i < algs.length; i++) {
    fixes.push(algs[i]);
    for (let j = i + 1; j < algs.length; j++) fixes.push([...algs[i], ...algs[j]]);
  }
  for (const fix of fixes) {
    const st = fix.length ? applyMovesTo(p, paired, fix) : paired;
    const s3 = reducedTo3(p, st);
    if (!s3 || !solvable3(m.p3, s3)) continue;
    const tail = solveKociemba(m.p3, s3, { target: 20, budgetMs: 250, check }).map((mv) => ({
      grip: m.grip3to.get(mv.grip)!,
      amount: mv.amount,
    }));
    const moves = [...centers, ...pairing, ...fix, ...tail];
    let at = 0;
    const stages = [
      ['Centers', centers.length],
      ['Edge pairing', pairing.length],
      ['Parity', fix.length],
      ['3×3 stage (two-phase)', tail.length],
    ].map(([label, len]) => {
      const st = { label: label as string, start: at, end: at + (len as number) };
      at += len as number;
      return st;
    });
    return { moves, stages };
  }
  return null;
}

function applyMovesTo(p: Puzzle, s: State, moves: Move[]): State {
  const cur = s.slice() as State;
  const tmp = new Uint16Array(s.length);
  for (const mv of moves) applyMoveInPlace(p, cur, mv, tmp);
  return cur;
}
