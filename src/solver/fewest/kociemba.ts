/**
 * 3×3×3 two-phase solving for engine puzzles: reads the engine state as 54 facelets and
 * hands it to the cubie-level solver in twophase.ts, then maps its face moves back to the
 * engine's outer grips.
 */
import type { Move, Puzzle, State } from '../../engine';
import { cubieSolvable, faceletsToCubie, solveFacelets, warmTwoPhase, __internals, type TwoPhaseOptions } from './twophase';

export type { TwoPhaseOptions };

const FACE_NAMES = ['U', 'R', 'F', 'D', 'L', 'B'];

interface Map3 {
  /** Facelet index (URFDLB layout) -> engine position. */
  pos: Int32Array;
  /** Face index 0..5 (U R F D L B) -> engine grip of that outer face. */
  grip: number[];
}

const mapCache = new WeakMap<Puzzle, Map3>();

function map3(p: Puzzle): Map3 {
  const hit = mapCache.get(p);
  if (hit) return hit;
  const pos = new Int32Array(54).fill(-1);
  const r = (v: number) => Math.round(v);
  __internals.GEOM.forEach((g, i) => {
    const axis = g.nrm.findIndex((v) => v !== 0);
    const q = p.stickers.findIndex((st) => {
      const n = st.normal;
      if (r(n[0]) !== g.nrm[0] || r(n[1]) !== g.nrm[1] || r(n[2]) !== g.nrm[2]) return false;
      for (let k = 0; k < 3; k++) if (k !== axis && r(st.center[k]) !== g.pos[k]) return false;
      return true;
    });
    if (q < 0) throw new Error('3×3×3: sticker layout not recognized');
    pos[i] = q;
  });
  const grip = FACE_NAMES.map((n) => p.gripByName.get(n)!);
  const m = { pos, grip };
  mapCache.set(p, m);
  return m;
}

/** Facelets 0..5 (U R F D L B) named by the face whose center has that color. */
function facelets(p: Puzzle, s: State): Uint8Array {
  const m = map3(p);
  const col = new Uint8Array(54);
  for (let i = 0; i < 54; i++) col[i] = p.stickers[s[m.pos[i]]].color;
  const name = new Uint8Array(256).fill(255);
  for (let face = 0; face < 6; face++) name[col[face * 9 + 4]] = face;
  for (let i = 0; i < 54; i++) {
    col[i] = name[col[i]];
    if (col[i] === 255) throw new Error('3×3×3: colors do not match the centers');
  }
  return col;
}

/** Build the tables ahead of time (e.g. while the user is still scrambling). */
export function warmKociemba(_p?: Puzzle): void {
  warmTwoPhase();
}

/** Solve a 3×3×3 state with two-phase. Returns engine moves on the outer faces. */
export function solveKociemba(p: Puzzle, s: State, opts: TwoPhaseOptions = {}): Move[] {
  const m = map3(p);
  return solveFacelets(facelets(p, s), opts).map(([face, amount]) => ({ grip: m.grip[face], amount }));
}

/** Is this 3×3×3 state solvable (right parities)? A wrongly reassembled or parity-broken state is not. */
export function solvable3(p: Puzzle, s: State): boolean {
  try {
    return cubieSolvable(faceletsToCubie(facelets(p, s)));
  } catch {
    return false;
  }
}
