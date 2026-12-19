import { describe, expect, it } from 'vitest';
import { CATALOG, makeShape } from '../../engine';
import { analyze } from './pieces';
import { stagePlan } from './stages';

const SPECS = [...CATALOG.map((c) => c.spec), 'cuboid-1x2x3', 'cuboid-3x4x5', 'cube-8'];

describe('stage plans', () => {
  it.each(SPECS)('%s: every movable piece is in exactly one stage', (spec) => {
    const p = makeShape(spec);
    const an = analyze(p);
    const ids = stagePlan(p).flatMap((s) => s.groups.flat());
    expect(new Set(ids).size).toBe(ids.length);
    // Pieces that only spin in place (Megaminx centers) or never move need no stage.
    const needed = p.pieces.filter((pc) => {
      if (an.kinds[pc.id] === 'fixed') return false;
      return !(p.def.family === 'megaminx' && an.kinds[pc.id] === 'center');
    });
    expect(new Set(ids)).toEqual(new Set(needed.map((pc) => pc.id)));
  });

  it('3x3 follows the layer-by-layer beginner method', () => {
    expect(stagePlan(makeShape('cube-3')).map((s) => s.label)).toEqual([
      'Cross',
      'First-layer corners',
      'Middle edges',
      'Last-layer edges',
      'Last-layer corners',
    ]);
  });

  it('big cubes: centers, then a 3x3 stage with edges first', () => {
    expect(stagePlan(makeShape('cube-5')).map((s) => s.label)).toEqual([
      'Centers',
      'Cross',
      'Middle edges',
      'Last-layer edges',
      'First-layer corners',
      'Last-layer corners',
    ]);
  });

  it('classifies pieces', () => {
    const count = (spec: string) => {
      const out: Record<string, number> = {};
      for (const k of analyze(makeShape(spec)).kinds) out[k] = (out[k] ?? 0) + 1;
      return out;
    };
    expect(count('cube-3')).toEqual({ corner: 8, edge: 12, center: 6 });
    expect(count('cube-5')).toEqual({ corner: 8, edge: 12, wing: 24, center: 54 });
    expect(count('pyraminx')).toEqual({ tip: 4, center: 4, edge: 6 });
    expect(count('skewb')).toEqual({ corner: 7, center: 6, fixed: 1 });
    expect(count('megaminx')).toEqual({ corner: 20, edge: 30, center: 12 });
  });
});
