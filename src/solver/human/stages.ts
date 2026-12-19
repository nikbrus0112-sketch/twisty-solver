/**
 * Stage plans: for each puzzle family, the order in which a person would solve the
 * pieces, with readable labels. Pieces are given by their home (solved) id; the solver
 * maps them through the chosen target rotation. Within a group the solver picks the
 * cheapest piece next; groups and stages are solved in order.
 */
import type { Puzzle } from '../../engine/types';
import { analyze, type PieceKind } from './pieces';

export interface StagePlan {
  label: string;
  /** Groups of home piece ids, solved in order (any order inside a group). */
  groups: number[][];
}

export function stagePlan(p: Puzzle): StagePlan[] {
  const an = analyze(p);
  const kinds = an.kinds;
  const all = p.pieces.map((pc) => pc.id).filter((i) => kinds[i] !== 'fixed');
  const y = (i: number) => p.pieces[i].center[1];
  const of = (ids: number[], ...ks: PieceKind[]) => ids.filter((i) => ks.includes(kinds[i]));
  const EPS = 1e-6;

  let plan: StagePlan[];
  switch (p.def.family) {
    case 'pyraminx':
      plan = [
        { label: 'Tips', groups: [of(all, 'tip')] },
        { label: 'Centers', groups: [of(all, 'center')] },
        { label: 'Edges', groups: [of(all, 'edge')] },
      ];
      break;
    case 'skewb': {
      const low = all.filter((i) => y(i) < -EPS);
      const dCenter = of(all, 'center').filter((i) => y(i) < -0.5);
      plan = [
        { label: 'First layer', groups: [dCenter, of(low, 'corner')] },
        { label: 'Last-layer corners', groups: [of(all, 'corner').filter((i) => y(i) > EPS)] },
        { label: 'Centers', groups: [of(all, 'center').filter((i) => !dCenter.includes(i))] },
      ];
      break;
    }
    case 'megaminx':
      plan = layered(of(all, 'edge', 'corner'), y, kinds, 'megaminx');
      break;
    default: {
      const [x, , z] = p.def.dims!;
      const ny = p.def.dims![1];
      if (p.def.family === 'cube' && x === 2) {
        plan = [
          { label: 'First layer', groups: [all.filter((i) => y(i) < 0)] },
          { label: 'Last layer', groups: [all.filter((i) => y(i) > 0)] },
        ];
      } else if (p.def.family === 'cube' && x === 3) {
        const low = all.filter((i) => y(i) < -0.5);
        const mid = all.filter((i) => Math.abs(y(i)) <= 0.5);
        const top = all.filter((i) => y(i) > 0.5);
        plan = [
          { label: 'Cross', groups: [of(all, 'center'), of(low, 'edge')] },
          { label: 'First-layer corners', groups: [of(low, 'corner')] },
          { label: 'Middle edges', groups: [of(mid, 'edge')] },
          { label: 'Last-layer edges', groups: [of(top, 'edge')] },
          { label: 'Last-layer corners', groups: [of(top, 'corner')] },
        ];
      } else if (p.def.family === 'cube') {
        // Big cubes: reduction style. Centers face by face (D, U, then the sides), edges
        // bottom to top, corners last.
        const centers = of(all, 'center');
        const faceOf = (i: number) => {
          const c = p.pieces[i].center;
          const h = x / 2 - 0.5;
          if (c[1] < -h + EPS) return 0;
          if (c[1] > h - EPS) return 1;
          if (c[2] > h - EPS) return 2;
          if (c[0] > h - EPS) return 3;
          if (c[2] < -h + EPS) return 4;
          return 5;
        };
        const centerGroups = [0, 1, 2, 3, 4, 5].map((f) => centers.filter((i) => faceOf(i) === f));
        const edges = of(all, 'edge', 'wing');
        const h = x / 2 - 0.5;
        // Then the 3x3 stage, edges first: each edge's wings are paired and placed together.
        // Parity is already settled by the first move of the centers stage.
        const corners = of(all, 'corner');
        plan = [
          { label: 'Centers', groups: centerGroups },
          { label: 'Cross', groups: [edges.filter((i) => y(i) < -h + EPS)] },
          { label: 'Middle edges', groups: [edges.filter((i) => Math.abs(y(i)) < h - EPS)] },
          { label: 'Last-layer edges', groups: [edges.filter((i) => y(i) > h - EPS)] },
          { label: 'First-layer corners', groups: [corners.filter((i) => y(i) < 0)] },
          { label: 'Last-layer corners', groups: [corners.filter((i) => y(i) > 0)] },
        ];
      } else {
        // Cuboids: layer by layer along the height.
        const h = ny / 2 - 0.5;
        const low = all.filter((i) => y(i) < -h + EPS);
        const top = all.filter((i) => y(i) > h - EPS && ny > 1);
        const mid = all.filter((i) => !low.includes(i) && !top.includes(i));
        // Centers go first, while few pieces are finished and search is cheap.
        plan = [
          { label: 'Centers', groups: [of(low, 'center'), of(mid, 'center'), of(top, 'center')] },
          { label: 'First layer', groups: [of(low, 'edge'), of(low, 'corner')] },
          { label: 'Middle layers', groups: layerGroups(of(mid, 'edge', 'corner'), y) },
          { label: 'Last-layer edges', groups: [of(top, 'edge')] },
          { label: 'Last-layer corners', groups: [of(top, 'corner')] },
        ];
        void z;
      }
    }
  }
  return plan
    .map((s) => ({ label: s.label, groups: s.groups.filter((g) => g.length > 0) }))
    .filter((s) => s.groups.length > 0);
}

/** Group pieces into horizontal layers, bottom first. */
function layerGroups(ids: number[], y: (i: number) => number): number[][] {
  const levels: number[] = [];
  for (const i of [...ids].sort((a, b) => y(a) - y(b))) {
    if (!levels.length || y(i) - levels[levels.length - 1] > 0.05) levels.push(y(i));
  }
  return levels.map((l) => ids.filter((i) => Math.abs(y(i) - l) <= 0.05 + 1e-9));
}

/** Megaminx: star, first-layer corners, then bands of edges+corners up to the last layer. */
function layered(all: number[], y: (i: number) => number, kinds: PieceKind[], _f: string): StagePlan[] {
  const levels = layerGroups(all, y);
  const out: StagePlan[] = [];
  const n = levels.length;
  // Merge levels into bands: each band ends with a corner level.
  const bands: number[][] = [];
  let cur: number[] = [];
  levels.forEach((lv, k) => {
    cur.push(...lv);
    const hasCorner = lv.some((i) => kinds[i] === 'corner');
    if (hasCorner || k === n - 1) {
      bands.push(cur);
      cur = [];
    }
  });
  if (cur.length) bands.push(cur);
  bands.forEach((band, k) => {
    const edges = band.filter((i) => kinds[i] === 'edge');
    const corners = band.filter((i) => kinds[i] === 'corner');
    if (k === 0) {
      out.push({ label: 'Star', groups: [edges] });
      out.push({ label: 'First-layer corners', groups: [corners] });
    } else if (k === bands.length - 1) {
      const topY = Math.max(...edges.map(y));
      const below = edges.filter((i) => y(i) < topY - 0.05);
      if (below.length) out.push({ label: `Layer ${k + 1}`, groups: [below] });
      out.push({ label: 'Last-layer edges', groups: [edges.filter((i) => !below.includes(i))] });
      out.push({ label: 'Last-layer corners', groups: [corners] });
    } else {
      out.push({ label: `Layer ${k + 1}`, groups: [edges, corners] });
    }
  });
  return out;
}
