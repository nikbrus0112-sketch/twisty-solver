/**
 * Solver for Pyraminx, Skewb and Megaminx of any layer count (2..10).
 *
 * Every turn on these shapes has odd order (3 or 5), so it is an even permutation: there is
 * never a parity case. That leaves two steps:
 *  1. Pieces that never leave their spot (tips and the like) are twisted home with plain turns.
 *  2. Every other piece type is solved with pure 3-cycles. A commutator [A, B] whose two
 *     halves share exactly one piece moves three pieces and nothing else; conjugating it by
 *     setup turns reaches any three positions of that piece type.
 * A few piece types of some sizes have no such cycle (on a Skewb, the corners and centers are
 * tied together like the 2-layer Skewb). Only a few turns move those, so they are solved first,
 * by a search from both ends.
 */
import { applyMoveInPlace, gripPerm, isSolved, simplify, type State } from '../../engine/state';
import type { Move, Puzzle } from '../../engine/types';
import type { SolveMode, SolveOptions, SolveResult, SolveStage } from '../types';

/** One piece type: an orbit of sticker positions, and every ordered 3-cycle on it. */
interface Orbit {
  /** Sticker positions, one orbit under all turns. */
  pos: number[];
  /** frame[i]: local indices of position i's whole piece within the orbit, in a turn-invariant order. */
  frame: number[][];
  piece: number[];
  /** Sticker positions of position i's piece in a turn-invariant order, for colour matching. */
  look: number[][];
  /** Distinct actions of single turns on the orbit (local indices), with a turn that does each. */
  gens: { move: Move; map: Int32Array; inv: Int32Array }[];
  /** For triple a*n*n+b*n+c (sticker a goes to b, b to c, c to a): -1 unreachable. */
  parent: Int32Array;
  via: Int32Array;
  depth: Uint8Array;
  base: Map<number, Move[]>;
}

interface Plan {
  orbits: Orbit[];
  /** Stickers solved by search before the 3-cycles, and the turns that move them. */
  base: { stickers: number[]; grips: number[] };
  /** Per grip: multi-sticker pieces that only twist in place. */
  twisters: { grip: number; stickers: number[] }[];
}

const plans = new WeakMap<Puzzle, Plan>();

function inverse(p: Puzzle, m: Move): Move {
  return { grip: m.grip, amount: p.grips[m.grip].order - m.amount };
}

function buildPlan(p: Puzzle, check: () => void): Plan {
  const cached = plans.get(p);
  if (cached) return cached;
  const n = p.stickers.length;

  // Sticker orbits.
  const root = Int32Array.from({ length: n }, (_, i) => i);
  const find = (i: number): number => (root[i] === i ? i : (root[i] = find(root[i])));
  for (const g of p.grips) for (let k = 0; k < g.src.length; k++) root[find(g.src[k])] = find(g.dst[k]);
  const members = new Map<number, number[]>();
  for (let i = 0; i < n; i++) {
    const r = find(i);
    if (!members.has(r)) members.set(r, []);
    members.get(r)!.push(i);
  }

  const fixed = new Set<number>(); // pieces that never change place
  const moving: number[][] = []; // one sticker orbit per piece type
  const seen = new Set<number>();
  for (const pos of members.values()) {
    const pieces = [...new Set(pos.map((s) => p.stickers[s].piece))];
    if (pieces.length === 1) fixed.add(pieces[0]);
    else if (!seen.has(pieces[0])) {
      pieces.forEach((id) => seen.add(id));
      moving.push(pos);
    }
  }
  const twisters = p.grips
    .map((g) => ({
      grip: g.index,
      stickers: g.pieces.filter((id) => fixed.has(id) && p.pieces[id].stickers.length > 1).flatMap((id) => p.pieces[id].stickers),
    }))
    .filter((t) => t.stickers.length);

  const { order, cycles } = findBaseCycles(p, moving, fixed, check);
  const orbits = order.map((k) => buildOrbit(p, moving[k], cycles[k], check));

  const searched = new Set(moving.filter((_, k) => !cycles[k].length).flatMap((pos) => pos.map((s) => p.stickers[s].piece)));
  const grips = p.grips.filter((g) => g.pieces.some((id) => searched.has(id)));
  for (const g of grips) for (const id of g.pieces) if (fixed.has(id) && p.pieces[id].stickers.length > 1) searched.add(id);
  const base = { stickers: [...searched].flatMap((id) => p.pieces[id].stickers), grips: grips.map((g) => g.index) };
  const plan = { orbits, base, twisters };
  plans.set(p, plan);
  return plan;
}

/**
 * A solving order for the piece types that have one, and for each a commutator [A, B] that 3-cycles it and
 * leaves every type before it alone; later types may be disturbed, as they are solved afterwards.
 *
 * The order is found back to front: a type can go just before the ones already chosen when A and
 * B share exactly one of its pieces, and otherwise share only pieces of those chosen types. (Pieces that never change place only spin
 * about one axis, so a commutator cancels on them and they don't count.) A and B are built up from single turns:
 * conjugates (g h g') and commutators of turns reach the thin sets of pieces deep layers need.
 */
function findBaseCycles(
  p: Puzzle,
  moving: number[][],
  fixed: Set<number>,
  check: () => void,
): { order: number[]; cycles: Move[][] } {
  const moves: Move[] = [];
  // moves[i ^ 1] is the inverse of moves[i].
  for (const g of p.grips) for (const amount of [1, g.order - 1]) moves.push({ grip: g.index, amount });
  const typeOf = new Int32Array(p.pieces.length).fill(-1);
  moving.forEach((pos, k) => pos.forEach((s) => (typeOf[p.stickers[s].piece] = k)));
  const perms = moves.map((m) => gripPerm(p, m.grip, m.amount));
  // Where each turn carries each piece.
  const pieceMap = perms.map((perm) => Int32Array.from(p.pieces, (pc) => p.stickers[perm[pc.stickers[0]]].piece));

  /** A sequence of turns and the pieces it changes. */
  interface Part {
    seq: number[];
    pieces: number[];
  }
  const mark = new Uint8Array(p.pieces.length);
  const keys = new Set<string>();
  const part = (seq: number[]): Part | null => {
    // Only pieces in one of the turned layers can change.
    const pieces: number[] = [];
    for (const i of seq) {
      for (const id of p.grips[moves[i].grip].pieces) {
        if (mark[id] || fixed.has(id)) continue;
        mark[id] = 1;
        const changed = p.pieces[id].stickers.some((s) => {
          let x = s;
          for (const j of seq) x = perms[j][x];
          return x !== s;
        });
        if (changed) pieces.push(id);
      }
    }
    for (const i of seq) for (const id of p.grips[moves[i].grip].pieces) mark[id] = 0;
    const key = pieces.sort((x, y) => x - y).join();
    if (!pieces.length || keys.has(key)) return null;
    keys.add(key);
    return { seq, pieces };
  };
  const invert = (seq: number[]) => seq.map((i) => i ^ 1).reverse();
  const commutator = (x: number[], y: number[]) => [...x, ...y, ...invert(x), ...invert(y)];

  const found: Move[][] = moving.map(() => []);
  let missing = moving.length;
  const inB = new Uint8Array(p.pieces.length);
  const order: number[] = []; // solving order

  /** Try [setup A setup', B] for every A. */
  const openCache = new Map<Part[], { missing: number; list: { a: Part; pieces: number[] }[] }>();
  const pair = (as: Part[], b: Part, setups: number[][]) => {
    for (const id of b.pieces) inB[id] = 1;
    // Turns keep each piece in its type, so only pieces of types still missing can count.
    let cached = openCache.get(as);
    if (!cached || cached.missing !== missing) {
      const list: { a: Part; pieces: number[] }[] = [];
      for (const a of as) {
        const pieces = a.pieces.filter((id) => !found[typeOf[id]].length);
        if (pieces.length) list.push({ a, pieces });
      }
      openCache.set(as, (cached = { missing, list }));
    }
    const open = cached.list;
    for (const setup of setups) {
      for (const { a, pieces } of open) {
        // The one not-yet-chosen type both move, if there is just one and they share one piece.
        let k = -1;
        let count = 0;
        for (let i = 0; i < pieces.length && count < 2; i++) {
          let id = pieces[i];
          for (let j = setup.length - 1; j >= 0; j--) id = pieceMap[setup[j] ^ 1][id];
          if (!inB[id]) continue;
          const type = typeOf[id];
          if (found[type].length) continue;
          k = type;
          count++;
        }
        if (count !== 1) continue;
        const A = [...setup, ...a.seq, ...invert(setup)];
        found[k] = simplify(p, commutator(A, b.seq).map((i) => moves[i]));
        order.unshift(k);
        missing--;
      }
    }
    for (const id of b.pieces) inB[id] = 0;
  };

  const all = moves.map((_, i) => i);
  // The puzzle looks the same from every axis, so one side of each pair only needs one axis.
  const axis = p.grips[0].normal.join();
  const near = all.filter((i) => p.grips[moves[i].grip].normal.join() === axis);
  const singles = all.map((i) => ({ seq: [i], pieces: p.grips[moves[i].grip].pieces.filter((id) => !fixed.has(id)) }));
  const lone = near.map((i) => singles[i]);
  const none = [[]] as number[][];
  const one = all.map((i) => [i]);

  const search = () => {
    for (const b of lone) if (missing) pair(singles, b, none);
    for (const b of lone) if (missing) (check(), pair(singles, b, one));

    let pairs: Part[] = [];
    if (missing) {
      for (const x of near) {
        check();
        for (const y of all) {
          const c = part(commutator([x], [y]));
          if (c) pairs.push(c);
        }
      }
      for (const b of singles) if (missing) (check(), pair(pairs, b, none));
      for (const b of singles) if (missing) (check(), pair(pairs, b, one));
    }
    if (missing) {
      const others: Part[] = [];
      keys.clear();
      for (const x of all) {
        check();
        for (const y of all) {
          const c = part(commutator([x], [y]));
          if (c) others.push(c);
        }
      }
      for (const b of others) if (missing) (check(), pair(pairs, b, none));
    }
  };
  // A second pass can use cycles that only became allowed once more types were chosen.
  for (let before = -1; missing && missing !== before; ) {
    before = missing;
    keys.clear();
    search();
  }
  return { order, cycles: found };
}

function buildOrbit(p: Puzzle, pos: number[], cycle: Move[], check: () => void): Orbit {
  const n = pos.length;
  const local = new Map(pos.map((s, i) => [s, i]));

  const gens: Orbit['gens'] = [];
  const full: Int32Array[] = []; // each gen on all stickers, to carry piece frames along
  const keys = new Set<string>();
  for (const g of p.grips) {
    for (let amount = 1; amount < g.order; amount++) {
      const perm = gripPerm(p, g.index, amount);
      const map = Int32Array.from(pos, (s) => local.get(perm[s])!);
      const key = map.join();
      if (keys.has(key) || map.every((x, i) => x === i)) continue;
      keys.add(key);
      const inv = new Int32Array(n);
      for (let i = 0; i < n; i++) inv[map[i]] = i;
      gens.push({ move: { grip: g.index, amount }, map, inv });
      full.push(perm);
    }
  }

  const look: number[][] = new Array(n);
  look[0] = [pos[0], ...p.pieces[p.stickers[pos[0]].piece].stickers.filter((s) => s !== pos[0])];
  const queue = [0];
  for (let q = 0; q < queue.length; q++) {
    const i = queue[q];
    gens.forEach((g, gi) => {
      const j = g.map[i];
      if (look[j]) return;
      look[j] = look[i].map((s) => full[gi][s]);
      queue.push(j);
    });
  }
  const frame = look.map((l) => l.filter((s) => local.has(s)).map((s) => local.get(s)!));
  const piece = pos.map((s) => p.stickers[s].piece);

  // Breadth-first over 3-cycles: conjugating by a turn moves all three points. A cycle
  // a → b → c → a is stored once, under the rotation that starts at its smallest point.
  const size = n * n * n;
  const parent = new Int32Array(size).fill(-1);
  const seen = new Uint8Array(size);
  const via = new Int32Array(size);
  const depth = new Uint8Array(size);
  const base = new Map<number, Move[]>();
  const todo = new Int32Array(Math.ceil(size / 3) + n);
  let tail = 0;
  const seed = (moves: Move[]) => {
    const state = Int32Array.from(pos);
    const to = new Int32Array(n);
    for (let i = 0; i < n; i++) {
      let s = state[i];
      for (const m of moves) s = gripPerm(p, m.grip, m.amount)[s];
      to[i] = local.get(s)!;
    }
    for (let a = 0; a < n; a++) {
      if (to[a] === a) continue;
      const key = cycleKey(n, a, to[a], to[to[a]]);
      if (seen[key]) continue;
      seen[key] = 1;
      parent[key] = key;
      base.set(key, moves);
      todo[tail++] = key;
    }
  };
  seed(cycle);
  seed(cycle.map((m) => inverse(p, m)).reverse());
  const nn = n * n;
  const invs = gens.map((g) => g.inv);
  const maps = gens.map((g) => g.map);
  const ng = invs.length;
  const total = (n * (n - 1) * (n - 2)) / 3;
  let known = tail;
  // Level by level. Early levels go forward from the frontier; once most cycles are known it
  // is cheaper to go backward: each unknown cycle stops at its first turn to a known one
  // (the turns are closed under inverses).
  for (let d = 0, lo = 0; known < total; d++) {
    if (d % 4 === 0) check();
    const hi = tail;
    if (known * 3 < total) {
      for (let q = lo; q < hi; q++) {
        const key = todo[q];
        const c = key % n;
        const b = ((key - c) / n) % n;
        const a = (key - c - b * n) / nn;
        for (let gi = 0; gi < ng; gi++) {
          const inv = invs[gi];
          const x = inv[a];
          const y = inv[b];
          const z = inv[c];
          const next = x < y ? (x < z ? x * nn + y * n + z : z * nn + x * n + y) : y < z ? y * nn + z * n + x : z * nn + x * n + y;
          if (seen[next]) continue;
          seen[next] = 1;
          parent[next] = key;
          via[next] = gi;
          depth[next] = d + 1;
          todo[tail++] = next;
        }
      }
    } else {
      for (let a = 0; a < n; a++)
        for (let b = a + 1; b < n; b++)
          for (let c = a + 1; c < n; c++) {
            if (c === b) continue;
            const key = a * nn + b * n + c;
            if (seen[key]) continue;
            for (let gi = 0; gi < ng; gi++) {
              const map = maps[gi];
              const x = map[a];
              const y = map[b];
              const z = map[c];
              const from = x < y ? (x < z ? x * nn + y * n + z : z * nn + x * n + y) : y < z ? y * nn + z * n + x : z * nn + x * n + y;
              if (!seen[from] || depth[from] !== d || from === key) continue;
              // Not yet marked: cycles found on this level must not seed others on it.
              parent[key] = from;
              via[key] = gi;
              depth[key] = d + 1;
              todo[tail++] = key;
              break;
            }
          }
      for (let q = hi; q < tail; q++) seen[todo[q]] = 1;
    }
    if (tail === hi) break;
    known += tail - hi;
    lo = hi;
  }
  return { pos, frame, piece, look, gens, parent, via, depth, base };
}

/** Index of the 3-cycle a → b → c → a, written from its smallest point. */
function cycleKey(n: number, a: number, b: number, c: number): number {
  if (a < b && a < c) return (a * n + b) * n + c;
  if (b < c) return (b * n + c) * n + a;
  return (c * n + a) * n + b;
}

/** The turns that send sticker a to b, b to c and c to a, leaving everything else alone. */
function cycleMoves(p: Puzzle, o: Orbit, a: number, b: number, c: number): Move[] {
  const n = o.pos.length;
  let key = cycleKey(n, a, b, c);
  if (o.parent[key] < 0) throw new Error(`${p.def.label}: a 3-cycle is out of reach.`);
  const setup: Move[] = [];
  while (o.parent[key] !== key) {
    setup.push(o.gens[o.via[key]].move);
    key = o.parent[key];
  }
  return [...setup, ...o.base.get(key)!, ...setup.map((m) => inverse(p, m)).reverse()];
}

/** Where each sticker of the orbit has to go: dest[i] = home position of what is at i. */
function targets(p: Puzzle, o: Orbit, state: State): Int32Array {
  const n = o.pos.length;
  const color = (s: number) => p.stickers[s].color;
  const now = o.look.map((l) => l.map((s) => color(state[s])).join());
  const home = o.look.map((l) => l.map(color).join());
  const dest = new Int32Array(n).fill(-1);
  const taken = new Uint8Array(n);
  const chosen: { from: number; to: number }[] = [];
  const assign = (from: number, to: number) => {
    o.frame[from].forEach((i, k) => {
      dest[i] = o.frame[to][k];
      taken[o.frame[to][k]] = 1;
    });
    chosen.push({ from, to });
  };
  // Pieces already home stay; the rest fill the remaining spots of their colours.
  for (let i = 0; i < n; i++) if (dest[i] < 0 && now[i] === home[i]) assign(i, i);
  for (let i = 0; i < n; i++) {
    if (dest[i] >= 0) continue;
    const to = home.findIndex((h, j) => !taken[j] && h === now[i]);
    if (to < 0) throw new Error('This position cannot be solved (is the puzzle assembled correctly?)');
    assign(i, to);
  }

  // Turns only make even permutations of pieces; with identical pieces, pick an even one.
  const goes = new Map(chosen.map((c) => [o.piece[c.from], o.piece[c.to]]));
  const visited = new Set<number>();
  let odd = 0;
  for (const start of goes.keys()) {
    let len = 0;
    for (let x = start; !visited.has(x); x = goes.get(x)!) {
      visited.add(x);
      len++;
    }
    if (len) odd ^= (len - 1) & 1;
  }
  if (odd) {
    for (let x = 0; x < chosen.length; x++) {
      const y = chosen.findIndex((c, k) => k > x && now[c.from] === now[chosen[x].from]);
      if (y < 0) continue;
      const a = chosen[x];
      const b = chosen[y];
      o.frame[a.from].forEach((i, k) => (dest[i] = o.frame[b.to][k]));
      o.frame[b.from].forEach((i, k) => (dest[i] = o.frame[a.to][k]));
      return dest;
    }
    throw new Error('This position cannot be solved (two pieces are swapped).');
  }
  return dest;
}

/** Shortest turns that bring the searched stickers home, found by searching from both ends. */
function solveBase(p: Puzzle, base: Plan['base'], state: State, check: () => void): Move[] {
  const { stickers } = base;
  const local = new Map(stickers.map((s, i) => [s, i]));
  const moves: Move[] = [];
  for (const grip of base.grips) for (let amount = 1; amount < p.grips[grip].order; amount++) moves.push({ grip, amount });
  // from[m][j]: which position's sticker ends up at j.
  const from = moves.map((m) => {
    const perm = gripPerm(p, m.grip, m.amount);
    const back = new Int32Array(stickers.length);
    stickers.forEach((s, i) => (back[local.get(perm[s])!] = i));
    return back;
  });
  const color = (s: number) => String.fromCharCode(48 + p.stickers[s].color);
  const turn = (key: string, m: number) => {
    let out = '';
    for (const i of from[m]) out += key[i];
    return out;
  };

  interface Side {
    seen: Map<string, Move[]>;
    frontier: string[];
  }
  const side = (key: string): Side => ({ seen: new Map([[key, []]]), frontier: [key] });
  const now = side(stickers.map((s) => color(state[s])).join(''));
  const home = side(stickers.map(color).join(''));
  if (home.seen.has(now.frontier[0])) return [];

  while (now.frontier.length && home.frontier.length && now.seen.size + home.seen.size < 3e6) {
    const [a, b] = now.frontier.length <= home.frontier.length ? [now, home] : [home, now];
    const next: string[] = [];
    let best: Move[] | null = null;
    for (const key of a.frontier) {
      check();
      const path = a.seen.get(key)!;
      for (let m = 0; m < moves.length; m++) {
        const k = turn(key, m);
        if (a.seen.has(k)) continue;
        const longer = [...path, moves[m]];
        a.seen.set(k, longer);
        next.push(k);
        const other = b.seen.get(k);
        if (!other) continue;
        const [there, back] = a === now ? [longer, other] : [other, longer];
        const full = [...there, ...back.map((x) => inverse(p, x)).reverse()];
        if (!best || full.length < best.length) best = full;
      }
    }
    if (best) return best;
    a.frontier = next;
  }
  throw new Error('This position cannot be solved (is the puzzle assembled correctly?)');
}

function solveOrbit(p: Puzzle, o: Orbit, state: State, check: () => void): Move[] {
  const n = o.pos.length;
  const dest = targets(p, o, state);
  const out: Move[] = [];
  const cycle = (a: number, b: number, c: number) => {
    out.push(...cycleMoves(p, o, a, b, c));
    const before = dest.slice();
    o.frame[a].forEach((x, k) => {
      const y = o.frame[b][k];
      const z = o.frame[c][k];
      dest[y] = before[x];
      dest[z] = before[y];
      dest[x] = before[z];
    });
  };
  const same = (i: number, j: number) => o.piece[i] === o.piece[j];
  const solved = (i: number) => dest[i] === i;

  for (let guard = 0; ; guard++) {
    if (guard > 6 * n) throw new Error(`${p.def.label}: the solver did not finish.`);
    check();
    // Cheapest cycle that puts at least one piece home (two count half).
    let best: [number, number, number] | null = null;
    let bestCost = Infinity;
    const offer = (a: number, b: number, c: number, gain: number) => {
      const key = cycleKey(n, a, b, c);
      if (o.parent[key] < 0) return;
      const cost = (o.depth[key] * 2 + 8) / gain;
      if (cost < bestCost) {
        bestCost = cost;
        best = [a, b, c];
      }
    };
    for (let x = 0; x < n; x++) {
      const y = dest[x];
      if (solved(x) || same(x, y)) continue;
      const z = dest[y];
      if (!same(z, x) && !same(z, y)) offer(x, y, z, z === dest[z] || dest[z] === x ? 2 : 1);
      else {
        // x and y trade places: send the third leg through another unfinished piece if any.
        for (let w = 0; w < n; w++) if (!same(w, x) && !same(w, y)) offer(x, y, w, solved(w) ? 0.25 : 1);
      }
    }
    if (best) {
      const [a, b, c] = best as [number, number, number];
      cycle(a, b, c);
      continue;
    }

    // Only twisted pieces are left. Pass one twist into another with two cycles.
    const x = dest.findIndex((d, i) => d !== i);
    if (x < 0) return out;
    const home = dest[x];
    const q = dest.findIndex((d, i) => d !== i && !same(i, x));
    if (q < 0) throw new Error('This position cannot be solved (one piece is twisted).');
    const r = o.piece.findIndex((_, i) => !same(i, x) && !same(i, q));
    cycle(x, q, r);
    cycle(q, home, dest[home]);
  }
}

export function solveCommutator(p: Puzzle, state: State, opts: SolveOptions = {}, mode: SolveMode = 'human'): SolveResult {
  const t0 = performance.now();
  const check = () => {
    if (opts.signal?.aborted) {
      const e = new Error('Solve cancelled');
      e.name = 'AbortError';
      throw e;
    }
  };
  check();
  const s = state.slice() as State;
  const tmp = new Uint16Array(s.length);
  const moves: Move[] = [];
  const stages: SolveStage[] = [];
  const stage = (label: string, seq: Move[]) => {
    const short = simplify(p, seq);
    if (!short.length) return;
    for (const m of short) applyMoveInPlace(p, s, m, tmp);
    stages.push({ label, start: moves.length, end: moves.length + short.length });
    for (const m of short) moves.push(m);
  };

  const done = (): SolveResult => ({
    mode,
    moves,
    stages,
    optimal: false,
    ms: performance.now() - t0,
    note: 'This size is solved piece by piece with 3-cycles in both modes.',
  });
  if (isSolved(p, s)) return done();

  opts.onProgress?.(0, 'Preparing');
  const plan = buildPlan(p, check);

  const color = (i: number) => p.stickers[i].color;
  const twists: Move[] = [];
  for (const t of plan.twisters) {
    const g = p.grips[t.grip];
    for (let a = 0; a < g.order; a++) {
      const perm = gripPerm(p, t.grip, a);
      if (!t.stickers.every((i) => color(s[i]) === color(perm[i]))) continue;
      if (a) twists.push({ grip: t.grip, amount: a });
      break;
    }
  }
  stage('Tips and pivots', twists);
  stage(p.def.family === 'skewb' ? 'Skewb corners and centers' : 'Face centers', solveBase(p, plan.base, s, check));

  const orbits = plan.orbits; // already in solving order
  const names = orbits.map((o) => ['Centers', 'Edges', 'Corners'][Math.min(o.look[0].length, 3) - 1]);
  orbits.forEach((o, k) => {
    check();
    const same = names.filter((x) => x === names[k]).length;
    const label = same > 1 ? `${names[k]} ${names.slice(0, k + 1).filter((x) => x === names[k]).length}` : names[k];
    opts.onProgress?.(k / orbits.length, label);
    stage(label, solveOrbit(p, o, s, check));
  });
  if (!isSolved(p, s)) throw new Error(`${p.def.label}: the solver did not finish.`);
  return done();
}
