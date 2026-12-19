import { describe, expect, it } from 'vitest';
import { CATALOG, makeShape } from './shapes';
import {
  applyMoves,
  formatMoves,
  invertMoves,
  isSolved,
  makeRng,
  parseMoves,
  scramble,
  simplify,
  solvedState,
} from './state';

const SPECS = [...CATALOG.map((c) => c.spec), 'cube-10', 'cuboid-1x2x3', 'cuboid-5x2x7'];

describe('state', () => {
  it.each(SPECS)('%s: scramble then inverse returns to solved', (spec) => {
    const p = makeShape(spec);
    const rng = makeRng(42);
    const scr = scramble(p, rng, 200);
    const s = applyMoves(p, solvedState(p), scr);
    expect(isSolved(p, s)).toBe(false);
    expect(isSolved(p, applyMoves(p, s, invertMoves(p, scr)))).toBe(true);
  });
  it.each(SPECS)('%s: notation round-trips and simplify preserves the state', (spec) => {
    const p = makeShape(spec);
    const scr = scramble(p, makeRng(7), 60);
    const text = formatMoves(p, scr);
    const back = parseMoves(p, text);
    expect([...applyMoves(p, solvedState(p), back)]).toEqual([...applyMoves(p, solvedState(p), scr)]);
    const doubled = [...scr, ...scr.slice(0, 10)];
    const simp = simplify(p, doubled);
    expect(simp.length).toBeLessThanOrEqual(doubled.length);
    expect([...applyMoves(p, solvedState(p), simp)]).toEqual([...applyMoves(p, solvedState(p), doubled)]);
  });
  it('seeded scrambles are reproducible', () => {
    const p = makeShape('cube-3');
    expect(formatMoves(p, scramble(p, makeRng(1)))).toBe(formatMoves(p, scramble(p, makeRng(1))));
  });
  it('simplify cancels across commuting moves', () => {
    const p = makeShape('cube-3');
    expect(formatMoves(p, simplify(p, parseMoves(p, "R L R' U U2 U")))).toBe('L');
  });
  it('wide moves expand to layers', () => {
    const p = makeShape('cube-5');
    expect(formatMoves(p, parseMoves(p, 'Rw'))).toBe('R 2R');
    expect(formatMoves(p, parseMoves(p, "3Rw'"))).toBe("R' 2R' M");
    const q = makeShape('cube-3');
    expect(formatMoves(q, parseMoves(q, 'Rw'))).toBe("R M'");
  });
  it('a whole-puzzle rotation still counts as solved', () => {
    const p = makeShape('cube-3');
    expect(isSolved(p, applyMoves(p, solvedState(p), parseMoves(p, "R M' L'")))).toBe(true);
  });
});
