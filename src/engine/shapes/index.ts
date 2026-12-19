import { buildPuzzle } from '../build';
import { buildCuboidFast } from '../fastcube';
import type { Puzzle, PuzzleDef } from '../types';
import { FAST_BUILD_ABOVE, makeCube, makeCuboid, MAX_CUBE_SIZE } from './cube';
import { makeMegaminx } from './megaminx';
import { makePyraminx } from './pyraminx';
import { makeSkewb } from './skewb';

export { makeCube, makeCuboid, makeMegaminx, makePyraminx, makeSkewb, MAX_CUBE_SIZE, FAST_BUILD_ABOVE };

/** What the shape picker offers. `spec` strings round-trip through makeShape. */
export const CATALOG: { spec: string; label: string; group: string }[] = [
  ...[2, 3, 4, 5, 6, 7].map((n) => ({ spec: `cube-${n}`, label: `${n}×${n}×${n}`, group: 'Cubes' })),
  { spec: 'pyraminx', label: 'Pyraminx', group: 'Other shapes' },
  { spec: 'skewb', label: 'Skewb', group: 'Other shapes' },
  { spec: 'megaminx', label: 'Megaminx', group: 'Other shapes' },
  ...['2x2x3', '3x3x2', '2x3x3', '3x3x4', '2x3x4', '3x3x5'].map((d) => ({
    spec: `cuboid-${d}`,
    label: d.replace(/x/g, '×'),
    group: 'Cuboids',
  })),
];

/**
 * Build a definition from a spec: "cube-N", "cuboid-AxBxC", "pyraminx", "skewb", "megaminx".
 * Throws an Error with a user-readable message on bad input.
 */
export function makeShapeDef(spec: string): PuzzleDef {
  const s = spec.trim().toLowerCase();
  if (s === 'pyraminx') return makePyraminx();
  if (s === 'skewb') return makeSkewb();
  if (s === 'megaminx') return makeMegaminx();
  let m = /^cube-(\d+)$/.exec(s);
  if (m) return makeCube(Number(m[1]));
  m = /^cuboid-(\d+)x(\d+)x(\d+)$/.exec(s);
  if (m) return makeCuboid(Number(m[1]), Number(m[2]), Number(m[3]));
  throw new Error(`Unknown shape "${spec}".`);
}

const cache = new Map<string, Puzzle>();

/** Build (and cache) a puzzle from a spec. */
export function makeShape(spec: string): Puzzle {
  const def = makeShapeDef(spec);
  let p = cache.get(def.id);
  if (!p) {
    p = def.dims && Math.max(...def.dims) > FAST_BUILD_ABOVE ? buildCuboidFast(def) : buildPuzzle(def);
    cache.set(def.id, p);
  }
  return p;
}
