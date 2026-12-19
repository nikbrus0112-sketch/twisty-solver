import { describe, expect, it } from 'vitest';
import { buildPuzzle, pieceSolid } from './build';
import { makeCube } from './shapes/cube';

describe('buildPuzzle', () => {
  it('3×3: 54 stickers, 26 pieces', () => {
    const p = buildPuzzle(makeCube(3));
    expect(p.stickers.length).toBe(54);
    expect(p.pieces.length).toBe(26);
    const sizes = p.pieces.map((x) => x.stickers.length).sort();
    expect(sizes.filter((n) => n === 3).length).toBe(8);
    expect(sizes.filter((n) => n === 2).length).toBe(12);
    expect(sizes.filter((n) => n === 1).length).toBe(6);
  });
  it('2×2: 24 stickers, 8 pieces', () => {
    const p = buildPuzzle(makeCube(2));
    expect(p.stickers.length).toBe(24);
    expect(p.pieces.length).toBe(8);
  });
  it('piece solids are closed boxes', () => {
    const p = buildPuzzle(makeCube(3));
    for (const piece of p.pieces) expect(pieceSolid(p, piece.id).length).toBe(6);
  });
});
