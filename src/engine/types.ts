import type { Vec3 } from './geom';

export type Family = 'cube' | 'cuboid' | 'pyraminx' | 'skewb' | 'megaminx';

/** A face of the (uncut) polyhedron. Polygon wound counter-clockwise seen from outside. */
export interface FaceDef {
  name: string;
  /** Index into PuzzleDef.palette. */
  color: number;
  polygon: Vec3[];
}

/**
 * A grip is one turnable part of the puzzle: every sticker whose center c satisfies
 * lo < dot(normal, c) < hi. Turning it by amount 1 rotates those stickers by 360°/order
 * clockwise as seen from outside, looking against `normal`.
 */
export interface GripDef {
  name: string;
  normal: Vec3;
  order: number;
  lo: number;
  hi: number;
}

export interface PuzzleDef {
  /** Stable id, e.g. "cube-3", "cuboid-2x3x4", "megaminx". */
  id: string;
  /** Human label, e.g. "3×3×3". */
  label: string;
  family: Family;
  faces: FaceDef[];
  grips: GripDef[];
  /** CSS colors. */
  palette: string[];
  /** Cube/cuboid only: [x, y, z] sizes. */
  dims?: [number, number, number];
  /** Pyraminx/Skewb/Megaminx only: layers (2..10). */
  size?: number;
}

export interface Sticker {
  id: number;
  face: number;
  color: number;
  polygon: Vec3[];
  center: Vec3;
  normal: Vec3;
  piece: number;
}

export interface Piece {
  id: number;
  stickers: number[];
  center: Vec3;
  /** Side (+1/-1) of each cut plane; with Puzzle.cuts this defines the piece's solid. */
  signature: Int8Array;
  /** Body polygons for pieces that are not simply cut by planes (even-layer Megaminx). */
  solid?: Vec3[][];
}

export interface Grip extends GripDef {
  index: number;
  /** Sticker positions moved by this grip. */
  stickers: number[];
  /** Pieces moved by this grip. */
  pieces: number[];
  /** perm[i] = position sticker at position i goes to after one turn (identity outside grip). */
  perm: Int32Array;
  /** Sparse form of `perm`: the positions this grip moves, and where each goes (dst[k] = perm[src[k]]). */
  src: Int32Array;
  dst: Int32Array;
}

export interface Puzzle {
  def: PuzzleDef;
  stickers: Sticker[];
  pieces: Piece[];
  grips: Grip[];
  gripByName: Map<string, number>;
  /** Sticker positions on each face. */
  faceStickers: number[][];
  /** All distinct cut planes (normal, offset). */
  cuts: { normal: Vec3; offset: number }[];
}

/** One atomic turn: grip index and amount in 1..order-1 (clockwise steps). */
export interface Move {
  grip: number;
  amount: number;
}
