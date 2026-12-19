/**
 * Staged human-method solver. Pieces are solved one at a time in the order of the
 * family's stage plan. Each piece is placed either by a short search that keeps every
 * finished piece in place (early pieces) or by a macro (3-cycle / twist) conjugated by a
 * few setup moves, which never touches finished pieces. Permutation parity of every
 * orbit of distinct pieces is fixed in the first step, so the last pieces of an orbit
 * can always be finished with 3-cycles.
 */
import { applyMoveInPlace, isSolved, makeRng, simplify, type State } from '../../engine/state';
import type { Move, Puzzle } from '../../engine/types';
import type { SolveOptions, SolveResult, SolveStage } from '../types';
import { macroLibrary, type MacroLibrary } from './macros';
import { analyze, chooseTarget, stateParity, type Analysis, type Target } from './pieces';
import { deepSearch } from './deep';
import { lastExhausted, meetInMiddle } from './search';
import { stagePlan } from './stages';

class Ctx {
  readonly p: Puzzle;
  readonly n: number;
  readonly s: State;
  readonly tmp: State;
  readonly posOf: Int32Array;
  readonly done: Uint8Array;
  readonly doneSlots: number[] = [];
  readonly stickerColor: Uint8Array;
  moves: Move[] = [];
  /** Allow one wide search when stuck (turned off once we start backing off). */
  wide = true;
  parity: number;

  constructor(
    readonly an: Analysis,
    readonly lib: MacroLibrary,
    readonly t: Target,
    state: State,
  ) {
    this.p = an.p;
    this.n = an.n;
    this.s = state.slice() as State;
    this.tmp = new Uint16Array(this.n);
    this.posOf = new Int32Array(this.n);
    this.done = new Uint8Array(this.n);
    this.stickerColor = Uint8Array.from(this.p.stickers, (x) => x.color);
    this.refreshPos();
    this.parity = stateParity(an, this.s, t);
  }

  refreshPos() {
    for (let i = 0; i < this.n; i++) this.posOf[this.s[i]] = i;
  }

  apply(seq: Move[]) {
    for (const m of seq) applyMoveInPlace(this.p, this.s, m, this.tmp);
    this.moves.push(...seq);
    this.refreshPos();
    this.parity = stateParity(this.an, this.s, this.t);
  }

  okAt(x: number) {
    return this.stickerColor[this.s[x]] === this.t.color[x];
  }

  slotCorrect(slot: number) {
    return this.p.pieces[slot].stickers.every((x) => this.okAt(x));
  }

  doneIntact() {
    for (let i = 0; i < this.n; i++) if (this.done[i] && !this.okAt(i)) return false;
    return true;
  }

  markDone(slot: number) {
    const st = this.p.pieces[slot].stickers;
    for (const x of st) this.done[x] = 1;
    this.doneSlots.push(slot);
  }

  /**
   * Un-finish two finished slots of the same orbit that hold identical pieces. With a
   * pair of twins back in play, any leftover swap becomes solvable by 3-cycles.
   */
  releaseTwins(slot: number): number[] | null {
    const orbit = this.an.pieceOrbit[slot];
    const byClass = new Map<number, number>();
    for (const d of this.doneSlots) {
      if (this.an.pieceOrbit[d] !== orbit) continue;
      const cls = this.an.twinClass[this.t.sticker[this.an.rep[d]]];
      const other = byClass.get(cls);
      if (other === undefined) {
        byClass.set(cls, d);
        continue;
      }
      const keep = this.doneSlots.filter((x) => x !== d && x !== other);
      this.done.fill(0);
      this.doneSlots.length = 0;
      for (const k of keep) this.markDone(k);
      return [other, d];
    }
    // No twin pair finished: in a small orbit, put all of it back in play.
    const orbitDone = this.doneSlots.filter((x) => this.an.pieceOrbit[x] === orbit);
    if (orbitDone.length && this.an.orbits[orbit].length <= 8) return this.release(orbitDone);
    return null;
  }

  /** Back off: un-finish the most recently finished slots so search has room again. */
  releaseRecent(count: number): number[] | null {
    if (!this.doneSlots.length) return null;
    return this.release(this.doneSlots.slice(-count));
  }

  private release(slots: number[]): number[] {
    const keep = this.doneSlots.filter((x) => !slots.includes(x));
    this.done.fill(0);
    this.doneSlots.length = 0;
    for (const k of keep) this.markDone(k);
    return slots;
  }

  /** Stickers that could fill position x0 (twins included), nearest first. */
  candidates(x0: number): number[] {
    const cls = this.an.twinClass[this.t.sticker[x0]];
    const out: number[] = [];
    for (let st = 0; st < this.n; st++) {
      if (this.an.twinClass[st] !== cls) continue;
      const pos = this.posOf[st];
      if (this.done[pos]) continue;
      if (this.an.dist[pos * this.n + x0] === 255) continue;
      out.push(st);
    }
    return out.sort((a, b) => this.an.dist[this.posOf[a] * this.n + x0] - this.an.dist[this.posOf[b] * this.n + x0]);
  }

  /** Best conjugated macro S M S' carrying position c to x0 without breaking finished pieces. */
  bestMacro(c: number, x0: number, avoid?: Set<number>): Move[] | null {
    const { macros, index, setups } = this.lib;
    const n = this.n;
    let best: Move[] | null = null;
    let bestCost = Infinity;
    for (const S of setups) {
      const sl = 2 * S.moves.length;
      if (sl >= bestCost) break;
      const list = index.get(S.perm[c] * n + (x0 < 0 ? -1 : S.perm[x0]));
      if (!list) continue;
      for (const id of list) {
        const m = macros[id];
        if (sl + m.moves.length >= bestCost) break;
        let ok = true;
        for (let k = 0; k < m.from.length; k++) {
          const y = S.inv[m.to[k]];
          if (this.done[y] || avoid?.has(y)) {
            const z = S.inv[m.from[k]];
            if (this.stickerColor[this.s[z]] !== this.t.color[y]) {
              ok = false;
              break;
            }
          }
        }
        if (!ok) continue;
        const inv = S.moves.map((mv) => ({ grip: mv.grip, amount: (this.p.grips[mv.grip].order - mv.amount) % this.p.grips[mv.grip].order })).reverse();
        const seq = simplify(this.p, [...S.moves, ...m.moves, ...inv]);
        if (seq.length < bestCost) {
          bestCost = seq.length;
          best = seq;
        }
      }
    }
    return best;
  }

  /** Any macro that moves the sticker at c somewhere outside `slotPos` without harm. */
  displace(c: number, slotPos: Set<number>): Move[] | null {
    const { macros, setups } = this.lib;
    let best: Move[] | null = null;
    for (const S of setups) {
      if (best && 2 * S.moves.length >= best.length) break;
      const sc = S.perm[c];
      for (const m of macros) {
        if (best && 2 * S.moves.length + m.moves.length >= best.length) break;
        const k0 = m.from.indexOf(sc);
        if (k0 < 0) continue;
        const dest = S.inv[m.to[k0]];
        if (slotPos.has(dest) || this.done[dest]) continue;
        let ok = true;
        for (let k = 0; k < m.from.length; k++) {
          const y = S.inv[m.to[k]];
          if (this.done[y] && this.stickerColor[this.s[S.inv[m.from[k]]]] !== this.t.color[y]) {
            ok = false;
            break;
          }
        }
        if (!ok) continue;
        const inv = S.moves.map((mv) => ({ grip: mv.grip, amount: (this.p.grips[mv.grip].order - mv.amount) % this.p.grips[mv.grip].order })).reverse();
        const seq = simplify(this.p, [...S.moves, ...m.moves, ...inv]);
        if (!best || seq.length < best.length) best = seq;
      }
    }
    return best;
  }

  search(extra: { from: number; to: number }[], need: number, budget: number, deep = false): Move[] | null {
    const items = [
      // Finished pieces stay put (twins may trade places: compared as sets).
      ...this.doneSlots.map((d) => ({ from: this.an.rep[d], to: this.an.rep[d] })),
      ...extra,
    ].map((it) => ({ ...it, cls: this.an.twinClass[this.t.sticker[it.to]] }));
    items.sort((a, b) => a.cls - b.cls);
    const groups: [number, number][] = [];
    for (let i = 0; i < items.length; ) {
      let j = i + 1;
      while (j < items.length && items[j].cls === items[i].cls) j++;
      if (j - i > 1) groups.push([i, j]);
      i = j;
    }
    const r = deep
      ? deepSearch(this.an, items, need, budget)
      : meetInMiddle(this.an, items.map((i) => i.from), items.map((i) => i.to), need, budget, 40, groups);
    return r ? simplify(this.p, r) : null;
  }

  /** Try a sequence; keep it if the slot ends correct and nothing finished broke. */
  tryApply(seq: Move[], slot: number): boolean {
    const saveS = this.s.slice();
    const saveLen = this.moves.length;
    const saveParity = this.parity;
    this.apply(seq);
    if (this.slotCorrect(slot) && this.doneIntact()) return true;
    this.s.set(saveS);
    this.moves.length = saveLen;
    this.parity = saveParity;
    this.refreshPos();
    return false;
  }

  solveSlot(slot: number): boolean {
    const st = this.p.pieces[slot].stickers;
    const x0 = this.an.rep[slot];
    const slotPos = new Set(st);
    const K = this.doneSlots.length + 1;
    const budget = Math.max(2000, Math.min(150000, Math.floor(3e6 / (K + 6))));
    for (let attempt = 0; attempt < 3; attempt++) {
      const cands = this.candidates(x0);
      if (!cands.length) throw new Error(`no piece can reach slot ${slot}`);
      const options: Move[][] = [];
      let impossible = true;
      for (const cnd of cands.slice(0, 2)) {
        const r = this.search([{ from: this.posOf[cnd], to: x0 }], this.parity, budget);
        if (r) options.push(r);
        if (!lastExhausted) impossible = false;
      }
      const shortSearch = options.length && Math.min(...options.map((o) => o.length)) <= 5;
      if (this.parity === 0 && !shortSearch) {
        for (const cnd of cands.slice(0, 3)) {
          const r = this.bestMacro(this.posOf[cnd], x0);
          if (r) options.push(r);
        }
      }
      options.sort((a, b) => a.length - b.length);
      for (const o of options) if (this.tryApply(o, slot)) return true;

      if (!options.length && impossible && cands.length <= 2) return false;
      if (!options.length && attempt === 0 && this.an.moves.length <= 24) {
        // Small puzzles: a deeper search guided by exact per-orbit distances.
        const r = this.search([{ from: this.posOf[cands[0]], to: x0 }], this.parity, 100000, true);
        if (r && this.tryApply(r, slot)) return true;
      }
      if (!options.length && attempt === 0 && this.wide) {
        // Nothing short found: search much wider before shuffling pieces around.
        const big = Math.min(400000, Math.floor(1e7 / (K + 6)));
        const r = this.search([{ from: this.posOf[cands[0]], to: x0 }], this.parity, big);
        if (r && this.tryApply(r, slot)) return true;
      }
      // Stuck: fix parity, or move the wanted piece out of the way and try again.
      if (this.parity !== 0) {
        const fix = this.search([], this.parity, 400000);
        if (!fix) throw new Error('could not fix parity');
        this.apply(fix);
        continue;
      }
      const c = this.posOf[cands[0]];
      const d = this.displace(c, slotPos);
      if (!d) break;
      this.apply(d);
    }
    return false;
  }
}

export function solveHumanImpl(p: Puzzle, state: State, opts: SolveOptions = {}): SolveResult {
  const t0 = performance.now();
  // Piece order is greedy; on the rare dead end, retry with a shuffled order.
  for (let attempt = 0; ; attempt++) {
    try {
      const r = attemptSolve(p, state, opts, attempt);
      return { ...r, ms: performance.now() - t0 };
    } catch (e) {
      if ((e as Error).name === 'AbortError' || attempt >= (p.def.family === 'cuboid' ? 7 : 2)) throw e;
    }
  }
}

function attemptSolve(p: Puzzle, state: State, opts: SolveOptions, attempt: number): SolveResult {
  const rng = makeRng(attempt * 7919 + 1);
  const an = analyze(p);
  const lib = macroLibrary(p);
  const target = chooseTarget(an, state);
  // Cuboids whose faces only half-turn have tiny, tightly coupled orbits: there, keeping
  // every orbit's parity even forces very long sequences. A retry drops that rule and
  // leans on the deep search to finish the last pieces instead.
  // Cuboids with some quarter-turn faces do better with the rule; try that first there.
  const parityFirst = p.grips.some((g) => g.order === 4);
  const unlock = p.def.family === 'cuboid' && attempt % 2 === (parityFirst ? 1 : 0);
  const ctxAn = unlock ? { ...an, locked: [], moveParity: new Int32Array(an.moves.length) } : an;
  const ctx = new Ctx(ctxAn, lib, target, state);
  const plan = stagePlan(p);
  const slotOf = (home: number) => p.stickers[target.rot[p.pieces[home].stickers[0]]].piece;
  const total = plan.reduce((a, s) => a + s.groups.reduce((b, g) => b + g.length, 0), 0);
  let solvedCount = 0;
  let releases = 0;
  const deadline = performance.now() + (p.def.family === 'cuboid' ? 5000 : 20000);
  const stages: SolveStage[] = [];
  const out: Move[] = [];

  for (const stage of plan) {
    const start = ctx.moves.length;
    for (const group of stage.groups) {
      const remaining = new Set(group.map(slotOf));
      while (remaining.size) {
        if (opts.signal?.aborted) throw new DOMException('Solve aborted', 'AbortError');
        for (const sl of [...remaining]) {
          if (ctx.slotCorrect(sl)) {
            ctx.markDone(sl);
            remaining.delete(sl);
            solvedCount++;
          }
        }
        if (!remaining.size) break;
        // Next: the slot whose nearest candidate is closest.
        let bestSlot = -1;
        let bestD = Infinity;
        for (const sl of remaining) {
          const x0 = an.rep[sl];
          const c = ctx.candidates(x0);
          const d = (c.length ? an.dist[ctx.posOf[c[0]] * an.n + x0] : 999) + (attempt ? rng() * 3 : 0);
          if (d < bestD) {
            bestD = d;
            bestSlot = sl;
          }
        }
        if (!ctx.solveSlot(bestSlot)) {
          if (performance.now() > deadline) throw new Error(`could not solve slot ${bestSlot}`);
          releases++;
          ctx.wide = false;
          const freed = ctx.releaseTwins(bestSlot) ?? (releases < 40 ? ctx.releaseRecent(1 + Math.floor(rng() * 4)) : null);
          if (!freed) throw new Error(`could not solve slot ${bestSlot}`);
          for (const f of freed) remaining.add(f);
          solvedCount -= freed.length;
          continue;
        }
        ctx.markDone(bestSlot);
        remaining.delete(bestSlot);
        solvedCount++;
        opts.onProgress?.(solvedCount / total, stage.label);
      }
    }
    const seq = simplify(p, ctx.moves.slice(start));
    stages.push({ label: stage.label, start: out.length, end: out.length + seq.length });
    out.push(...seq);
  }
  if (!isSolved(p, ctx.s)) throw new Error('Human solver finished without solving the puzzle');
  return { mode: 'human', moves: out, stages, optimal: false, ms: 0 };
}
