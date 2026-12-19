import { describe, expect, it } from 'vitest';
import { buildPuzzle } from './build';
import { buildCuboidFast } from './fastcube';
import { makeCuboid } from './shapes/cube';
import { makeShape } from './shapes';
import { applyMove, applyMoves, gripPerm, invertMoves, isSolved, makeRng, scramble, solvedState } from './state';
import type { Puzzle } from './types';

const k = (p: Puzzle, id: number) => {
  const s = p.stickers[id];
  return [...s.center, ...s.normal].map((v) => Math.round(v * 2)).join(',');
};

describe('fast cuboid builder', () => {
  for (const dims of [[2, 2, 2], [3, 3, 3], [4, 4, 4], [5, 5, 5], [2, 3, 4], [3, 3, 5], [1, 2, 3], [4, 2, 4]] as [number, number, number][]) {
    it(`matches the generic builder on ${dims.join('x')}`, () => {
      const def = makeCuboid(...dims);
      const a = buildPuzzle(def);
      const b = buildCuboidFast(def);
      expect(b.stickers.length).toBe(a.stickers.length);
      expect(b.pieces.length).toBe(a.pieces.length);
      // Sticker correspondence by geometry.
      const bByKey = new Map(b.stickers.map((s) => [k(b, s.id), s.id]));
      const map = a.stickers.map((s) => bByKey.get(k(a, s.id))!);
      expect(new Set(map).size).toBe(a.stickers.length);
      for (const s of a.stickers) {
        const t = b.stickers[map[s.id]];
        expect(t.face).toBe(s.face);
        expect(t.color).toBe(s.color);
        // Same piece partition.
        for (const o of a.pieces[s.piece].stickers) expect(b.stickers[map[o]].piece).toBe(t.piece);
        // Same signature.
        expect([...b.pieces[t.piece].signature]).toEqual([...a.pieces[s.piece].signature]);
      }
      expect(b.grips.map((g) => g.name)).toEqual(a.grips.map((g) => g.name));
      a.grips.forEach((g, gi) => {
        const h = b.grips[gi];
        expect(h.order).toBe(g.order);
        for (let i = 0; i < g.perm.length; i++) expect(h.perm[map[i]]).toBe(map[g.perm[i]]);
        expect(h.pieces.length).toBe(g.pieces.length);
      });
    });
  }
});

describe('sparse moves', () => {
  it('match the full permutations', () => {
    for (const spec of ['cube-3', 'cube-5', 'cuboid-2x3x4', 'megaminx', 'pyraminx']) {
      const p = makeShape(spec);
      const rng = makeRng(7);
      let s = applyMoves(p, solvedState(p), scramble(p, rng, 30));
      for (let i = 0; i < 40; i++) {
        const g = Math.floor(rng() * p.grips.length);
        const amount = 1 + Math.floor(rng() * (p.grips[g].order - 1));
        const perm = gripPerm(p, g, amount);
        const want = new Uint16Array(s.length);
        for (let j = 0; j < s.length; j++) want[perm[j]] = s[j];
        s = applyMove(p, s, { grip: g, amount });
        expect([...s]).toEqual([...want]);
      }
    }
  });
});

describe('big cubes', () => {
  it('build a 100×100×100 and undo a scramble', () => {
    const p = makeShape('cube-100');
    expect(p.stickers.length).toBe(60000);
    expect(p.pieces.length).toBe(100 ** 3 - 98 ** 3);
    expect(p.grips.length).toBe(300);
    expect(p.gripByName.get('50R')).toBeDefined();
    const mv = scramble(p, makeRng(3), 300);
    const s = applyMoves(p, solvedState(p), mv);
    expect(isSolved(p, s)).toBe(false);
    expect(isSolved(p, applyMoves(p, s, invertMoves(p, mv)))).toBe(true);
  });
  it('rejects 101', () => {
    expect(() => makeShape('cube-101')).toThrow(/1 to 100/);
  });
});
