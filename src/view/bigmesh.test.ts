import { describe, expect, it } from 'vitest';
import { makeShape, solvedState } from '../engine';
import { buildBigCubeObject, layerBands } from './bigmesh';

describe('layer outline', () => {
  const p = makeShape('cube-20');
  const grip = (n: string) => p.gripByName.get(n)!;

  it('maps grips to slabs and merges touching layers', () => {
    expect(layerBands(p, [grip('R')])).toEqual([{ axis: 0, a: 9, b: 10 }]);
    expect(layerBands(p, [grip('2L')])).toEqual([{ axis: 0, a: -9, b: -8 }]);
    expect(layerBands(p, [grip('2R'), grip('R')])).toEqual([{ axis: 0, a: 8, b: 10 }]);
  });

  it('leaves turning alone', () => {
    const obj = buildBigCubeObject(p);
    obj.highlightGrips!([grip('3U')]);
    expect(obj.beginTurn!(grip('3U'))).toHaveLength(1);
    obj.highlightGrips!(null);
    obj.endTurn!();
    obj.setColors(solvedState(p));
    expect(obj.colorAt(0)).toBe(obj.shown[0]);
    obj.dispose();
  });
});
