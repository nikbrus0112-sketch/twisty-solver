import { describe, expect, it } from 'vitest';
import { applyMoves, makeShape, solvedState, type Puzzle, type Vec3 } from '../engine';
import { faceProgress, markRects, netLayout } from './netview';

const SHAPES = ['cube-2', 'cube-3', 'cube-12', 'cuboid-2x3x4', 'cuboid-1x2x3'];

describe('netLayout', () => {
  it.each(SHAPES)('%s: every sticker gets its own cell inside its face', (spec) => {
    const p = makeShape(spec);
    const l = netLayout(p)!;
    const seen = new Set<number>();
    for (const s of p.stickers) {
      const f = l.faces[l.face[s.id]];
      const x = l.col[s.id];
      const y = l.row[s.id];
      expect(x >= f.x && x < f.x + f.w && y >= f.y && y < f.y + f.h).toBe(true);
      seen.add(y * l.width + x);
    }
    expect(seen.size).toBe(p.stickers.length);
  });

  it.each(SHAPES)('%s: cells that touch in the net touch on the puzzle', (spec) => {
    const p = makeShape(spec);
    const l = netLayout(p)!;
    const at = new Map<string, number>();
    for (const s of p.stickers) at.set(`${l.col[s.id]},${l.row[s.id]}`, s.id);
    const dist = (a: Vec3, b: Vec3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
    for (const s of p.stickers) {
      for (const [dx, dy] of [[1, 0], [0, 1]]) {
        const t = at.get(`${l.col[s.id] + dx},${l.row[s.id] + dy}`);
        if (t === undefined) continue;
        const same = l.face[t] === l.face[s.id];
        // Same face: one unit apart. Across a fold: half a unit each way round the edge.
        expect(dist(s.center, p.stickers[t].center)).toBeCloseTo(same ? 1 : Math.SQRT1_2, 6);
      }
    }
  });

  it('puts faces in the standard net positions', () => {
    const l = netLayout(makeShape('cube-3'))!;
    expect([l.width, l.height]).toEqual([12, 9]);
    expect([l.faces.U.x, l.faces.U.y]).toEqual([3, 0]);
    expect([l.faces.L.x, l.faces.F.x, l.faces.R.x, l.faces.B.x]).toEqual([0, 3, 6, 9]);
    expect([l.faces.D.x, l.faces.D.y]).toEqual([3, 6]);
  });

  it('is null for other shapes', () => {
    expect(netLayout(makeShape('skewb'))).toBeNull();
  });
});

describe('faceProgress', () => {
  it('is 1 everywhere when solved, and drops on turned faces', () => {
    const p: Puzzle = makeShape('cube-3');
    const s = solvedState(p);
    expect(faceProgress(p, s)).toEqual([1, 1, 1, 1, 1, 1]);
    const turned = applyMoves(p, s, [{ grip: p.gripByName.get('R')!, amount: 1 }]);
    // Faces in def order U D F B R L: R and L stay uniform, the others lose a column.
    expect(faceProgress(p, turned)).toEqual([2 / 3, 2 / 3, 2 / 3, 2 / 3, 1, 1]);
  });
});

describe('markRects', () => {
  it('outlines the face and marks four strips for an outer layer, four strips for an inner one', () => {
    const p = makeShape('cube-12');
    const l = netLayout(p)!;
    const outer = markRects(p, l, [p.gripByName.get('R')!]);
    expect(outer.filter((m) => m.full)).toHaveLength(1);
    expect(outer).toHaveLength(5);
    const inner = markRects(p, l, [p.gripByName.get('3R')!]);
    expect(inner).toHaveLength(4);
    for (const m of inner) expect([m.w, m.h].sort((a, b) => a - b)).toEqual([1, 12]);
  });
});
