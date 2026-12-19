import { describe, expect, it } from 'vitest';
import { applyMoves, makeShape, solvedState } from '../../engine';
import { macroLibrary } from './macros';
import { analyze } from './pieces';

/** Kinds of the pieces a macro moves, e.g. "edge+edge+edge"; pure = only those move. */
function effects(spec: string) {
  const p = makeShape(spec);
  const an = analyze(p);
  const lib = macroLibrary(p);
  const out = new Set<string>();
  for (const m of lib.macros) {
    const pcs = [...new Set(Array.from(m.from, (x) => p.stickers[x].piece))];
    out.add(pcs.map((x) => an.kinds[x]).sort().join('+'));
  }
  return { p, lib, out };
}

describe('macro library', () => {
  it('3x3: pure edge and corner 3-cycles, corner twists and edge flips', () => {
    const { out } = effects('cube-3');
    expect(out).toContain('edge+edge+edge');
    expect(out).toContain('corner+corner+corner');
    expect(out).toContain('corner+corner');
    expect(out).toContain('edge+edge');
  });

  it('5x5: wing and center 3-cycles', () => {
    const { out } = effects('cube-5');
    expect(out).toContain('wing+wing+wing');
    expect(out).toContain('center+center+center');
  });

  it('macros do exactly what their effect says', () => {
    for (const spec of ['cube-3', 'megaminx', 'pyraminx']) {
      const { p, lib } = effects(spec);
      for (const m of lib.macros.slice(0, 200)) {
        const s = applyMoves(p, solvedState(p), m.moves);
        const moved = new Map<number, number>();
        for (let i = 0; i < s.length; i++) if (s[i] !== i) moved.set(s[i], i);
        expect(moved.size).toBe(m.from.length);
        for (let k = 0; k < m.from.length; k++) expect(moved.get(m.from[k])).toBe(m.to[k]);
      }
    }
  });

  it.each(['cube-3', 'cube-5', 'cube-7', 'megaminx', 'cuboid-3x3x5'])('%s: builds in under 2 s', (spec) => {
    const { lib } = effects(spec);
    expect(lib.ms).toBeLessThan(2000);
  });
});
