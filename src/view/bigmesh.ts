// Renderer object for big cubes and cuboids (any side above 10, up to 100×100×100).
// One instanced mesh draws every sticker in a single call; the body is a dark box. While a
// layer turns, its stickers move into a second instanced mesh and the body splits into up to
// three slabs, of which the turning one rotates with them.
import * as THREE from 'three';
import type { Puzzle, State, Vec3 } from '../engine';
import type { PuzzleObject } from './meshes';

const BODY_COLOR = 0x08090b;
/** Use this renderer above this many layers on any axis (matches the engine's fast builder). */
export const BIG_MESH_ABOVE = 10;

export function useBigMesh(puzzle: Puzzle): boolean {
  return !!puzzle.def.dims && Math.max(...puzzle.def.dims) > BIG_MESH_ABOVE;
}

export function buildBigCubeObject(puzzle: Puzzle): PuzzleObject {
  const [X, Y, Z] = puzzle.def.dims!;
  const half = new THREE.Vector3(X / 2, Y / 2, Z / 2);
  const n = puzzle.stickers.length;
  const root = new THREE.Group();
  const radius = half.length();

  // Sticker quad, slightly inset; built in the XY plane facing +Z.
  const quad = new THREE.PlaneGeometry(0.88, 0.88);
  const stickerMat = new THREE.MeshStandardMaterial({ roughness: 0.55, metalness: 0 });
  const stat = new THREE.InstancedMesh(quad, stickerMat, n);
  const lift = 0.004 * Math.max(1, radius / 10);
  const matrices = new Float32Array(n * 16);
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const zAxis = new THREE.Vector3(0, 0, 1);
  const one = new THREE.Vector3(1, 1, 1);
  const pos = new THREE.Vector3();
  const nrm = new THREE.Vector3();
  for (const s of puzzle.stickers) {
    nrm.set(...s.normal);
    q.setFromUnitVectors(zAxis, nrm);
    pos.set(...s.center).addScaledVector(nrm, lift);
    m4.compose(pos, q, one);
    m4.toArray(matrices, s.id * 16);
  }
  stat.instanceMatrix.array.set(matrices);
  stat.instanceMatrix.needsUpdate = true;
  const palette = puzzle.def.palette.map((c) => new THREE.Color(c));
  const shown = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    shown[i] = puzzle.stickers[i].color;
    stat.setColorAt(i, palette[shown[i]]);
  }
  stat.instanceColor!.needsUpdate = true;
  stat.frustumCulled = false;
  root.add(stat);

  // Turning layer: a group holding a second instanced mesh and the turning body slab.
  const maxMoved = Math.max(...puzzle.grips.map((g) => g.src.length));
  const moving = new THREE.InstancedMesh(quad, stickerMat, maxMoved);
  moving.count = 0;
  moving.frustumCulled = false;
  const turning = new THREE.Group();
  turning.add(moving);
  root.add(turning);

  const bodyMat = new THREE.MeshStandardMaterial({ color: BODY_COLOR, roughness: 0.7, metalness: 0.1 });
  const box = new THREE.BoxGeometry(1, 1, 1);
  const slabs = [0, 1, 2].map(() => new THREE.Mesh(box, bodyMat));
  const setSlab = (mesh: THREE.Mesh, axis: number, a: number, b: number) => {
    mesh.visible = b - a > 1e-6;
    const size = [X, Y, Z];
    size[axis] = b - a;
    mesh.scale.set(size[0], size[1], size[2]);
    mesh.position.set(0, 0, 0);
    mesh.position.setComponent(axis, (a + b) / 2);
  };
  const wholeBody = () => {
    root.add(slabs[0]);
    setSlab(slabs[0], 0, -half.x, half.x);
    slabs[1].visible = slabs[2].visible = false;
  };
  slabs.forEach((s) => root.add(s));
  wholeBody();

  let turningGrip = -1;
  const hidden = new THREE.Matrix4().makeScale(0, 0, 0);
  const color = new THREE.Color();

  // Sticker lookup for picking: (face index, cell) from the hit point.
  const keyOf = (c: Vec3, nv: Vec3) =>
    [...c, ...nv].map((v) => Math.round(v * 2)).join(',');
  const byKey = new Map<string, number>();
  for (const s of puzzle.stickers) byKey.set(keyOf(s.center, s.normal), s.id);

  const obj: PuzzleObject = {
    root,
    pieceGroups: [],
    pieceMeshes: [],
    radius,
    shown,
    setColors(state) {
      let dirty = false;
      for (let i = 0; i < n; i++) {
        const c = puzzle.stickers[state[i]].color;
        if (shown[i] === c) continue;
        shown[i] = c;
        stat.setColorAt(i, palette[c]);
        dirty = true;
      }
      if (dirty) stat.instanceColor!.needsUpdate = true;
    },
    setColorsAt(state, positions) {
      let dirty = false;
      for (let k = 0; k < positions.length; k++) {
        const i = positions[k];
        const c = puzzle.stickers[state[i]].color;
        if (shown[i] === c) continue;
        shown[i] = c;
        stat.setColorAt(i, palette[c]);
        dirty = true;
      }
      if (dirty) stat.instanceColor!.needsUpdate = true;
    },
    colorAt(position) {
      stat.getColorAt(position, color);
      let best = -1;
      let bestD = Infinity;
      palette.forEach((c, i) => {
        const d = (c.r - color.r) ** 2 + (c.g - color.g) ** 2 + (c.b - color.b) ** 2;
        if (d < bestD) {
          bestD = d;
          best = i;
        }
      });
      return best;
    },
    showInner() {},
    beginTurn(grip) {
      if (turningGrip >= 0) obj.endTurn!();
      turningGrip = grip;
      const g = puzzle.grips[grip];
      const ids = g.src;
      for (let k = 0; k < ids.length; k++) {
        const i = ids[k];
        m4.fromArray(matrices, i * 16);
        moving.setMatrixAt(k, m4);
        moving.setColorAt(k, palette[shown[i]]);
        stat.setMatrixAt(i, hidden);
      }
      moving.count = ids.length;
      moving.instanceMatrix.needsUpdate = true;
      if (moving.instanceColor) moving.instanceColor.needsUpdate = true;
      stat.instanceMatrix.needsUpdate = true;
      // Split the body along the grip axis into [−h, lo], [lo, hi], [hi, h].
      const axis = Math.abs(g.normal[0]) > 0.5 ? 0 : Math.abs(g.normal[1]) > 0.5 ? 1 : 2;
      const h = half.getComponent(axis);
      const sign = g.normal[axis] > 0 ? 1 : -1;
      // Grip interval along its normal, mapped onto the axis.
      let a = Math.max(-h, g.lo);
      let b = Math.min(h, g.hi);
      if (sign < 0) [a, b] = [-b, -a];
      setSlab(slabs[0], axis, -h, a);
      setSlab(slabs[1], axis, a, b);
      setSlab(slabs[2], axis, b, h);
      turning.add(slabs[1]);
      return [turning];
    },
    endTurn() {
      if (turningGrip < 0) return;
      const ids = puzzle.grips[turningGrip].src;
      for (let k = 0; k < ids.length; k++) {
        m4.fromArray(matrices, ids[k] * 16);
        stat.setMatrixAt(ids[k], m4);
      }
      stat.instanceMatrix.needsUpdate = true;
      moving.count = 0;
      turning.quaternion.identity();
      root.add(slabs[1]);
      wholeBody();
      turningGrip = -1;
    },
    pick(ray) {
      // Ray against the axis-aligned box of the puzzle.
      const bb = new THREE.Box3(half.clone().negate(), half.clone());
      const hit = ray.intersectBox(bb, new THREE.Vector3());
      if (!hit) return null;
      // Face: the axis where the hit point is on the boundary.
      let axis = 0;
      let best = Infinity;
      for (let a = 0; a < 3; a++) {
        const d = Math.abs(Math.abs(hit.getComponent(a)) - half.getComponent(a));
        if (d < best) {
          best = d;
          axis = a;
        }
      }
      const nv: Vec3 = [0, 0, 0];
      nv[axis] = Math.sign(hit.getComponent(axis)) || 1;
      const c: Vec3 = [0, 0, 0];
      for (let a = 0; a < 3; a++) {
        if (a === axis) c[a] = nv[a] * half.getComponent(a);
        else {
          const hA = half.getComponent(a);
          const cell = Math.min(2 * hA - 1, Math.max(0, Math.floor(hit.getComponent(a) + hA)));
          c[a] = cell - hA + 0.5;
        }
      }
      const position = byKey.get(keyOf(c, nv));
      return position === undefined ? null : { position, point: [hit.x, hit.y, hit.z] };
    },
    dispose() {
      quad.dispose();
      box.dispose();
      stickerMat.dispose();
      bodyMat.dispose();
      stat.dispose();
      moving.dispose();
    },
  };
  return obj;
}
