import { describe, expect, it } from 'vitest';
import { makeShape } from './shapes';
import { applyMoves, parseMoves, solvedState } from './state';

describe('moves', () => {
  const p = makeShape('cube-3');
  it('every 3×3 grip to the 4th power is identity', () => {
    for (let g = 0; g < p.grips.length; g++) {
      const s = applyMoves(p, solvedState(p), Array(4).fill({ grip: g, amount: 1 }));
      expect([...s]).toEqual([...solvedState(p)]);
    }
  });
  it("R U R' U' has order 6", () => {
    const seq = parseMoves(p, "R U R' U'");
    let s = solvedState(p);
    const seen: number[] = [];
    for (let k = 1; k <= 6; k++) {
      s = applyMoves(p, s, seq);
      if ([...s].every((v, i) => v === i)) seen.push(k);
    }
    expect(seen).toEqual([6]);
  });
  it('R turns the F face up (clockwise seen from the right)', () => {
    const s = applyMoves(p, solvedState(p), parseMoves(p, 'R'));
    // The sticker now at the U face's front-right corner came from F.
    const uFace = p.def.faces.findIndex((f) => f.name === 'U');
    const fFace = p.def.faces.findIndex((f) => f.name === 'F');
    const pos = p.faceStickers[uFace].find((i) => p.stickers[i].center[0] > 0.9 && p.stickers[i].center[2] > 0.9)!;
    expect(p.stickers[s[pos]].face).toBe(fFace);
  });
});
