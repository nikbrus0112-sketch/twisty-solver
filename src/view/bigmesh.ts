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

/** Most separate slabs the outline can show at once. */
const MAX_BANDS = 12;

export interface LayerBand {
  axis: number;
  /** Extent along the axis, in puzzle units from the centre. */
  a: number;
  b: number;
}

/** A grip's slab mapped onto its puzzle axis. */
function gripBand(puzzle: Puzzle, grip: number): LayerBand {
  const g = puzzle.grips[grip];
  const axis = Math.abs(g.normal[0]) > 0.5 ? 0 : Math.abs(g.normal[1]) > 0.5 ? 1 : 2;
  const h = puzzle.def.dims![axis] / 2;
  let a = Math.max(-h, g.lo);
  let b = Math.min(h, g.hi);
  if (g.normal[axis] < 0) [a, b] = [-b, -a];
  return { axis, a, b };
}

/** Slabs covered by these grips, with touching layers on one axis merged. */
export function layerBands(puzzle: Puzzle, grips: number[]): LayerBand[] {
  const sorted = grips.map((g) => gripBand(puzzle, g)).sort((x, y) => x.axis - y.axis || x.a - y.a);
  const out: LayerBand[] = [];
  for (const band of sorted) {
    const last = out[out.length - 1];
    if (last && last.axis === band.axis && band.a <= last.b + 1e-6) last.b = Math.max(last.b, band.b);
    else out.push(band);
  }
  return out;
}

/**
 * Sticker material: each instance is a full cell, and the shader draws the dark gap around it,
 * anti-aliased and faded out once a cell is only a few pixels (which is what caused moiré with
 * inset quads). It also draws the selected-layer outline, in puzzle coordinates, so the band
 * follows a layer while it turns.
 */
function stickerMaterial(uniforms: Record<string, THREE.IUniform>): THREE.MeshStandardMaterial {
  // Matte: with the lights next to the camera, a glossier face seen head-on turns pastel.
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.92, metalness: 0 });
  const gap = new THREE.Color(BODY_COLOR);
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms, { uGap: { value: gap } });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
varying vec2 vCell;
varying vec3 vBodyPos;
varying vec3 vBodyNormal;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
vCell = position.xy;
vBodyPos = (instanceMatrix * vec4(transformed, 1.0)).xyz;
vBodyNormal = mat3(instanceMatrix) * vec3(0.0, 0.0, 1.0);`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
uniform vec3 uGap;
uniform vec3 uHalf;
uniform vec3 uBands[${MAX_BANDS}];
uniform int uBandCount;
uniform float uPixelRatio;
varying vec2 vCell;
varying vec3 vBodyPos;
varying vec3 vBodyNormal;`)
      .replace('#include <color_fragment>', `#include <color_fragment>
{
  vec2 w = max(fwidth(vCell), vec2(1e-5));
  vec2 edge = 0.5 - abs(vCell);
  vec2 cover = clamp((0.06 - edge) / w + 0.5, 0.0, 1.0) * smoothstep(3.5, 9.0, 1.0 / w);
  diffuseColor.rgb = mix(diffuseColor.rgb, uGap, max(cover.x, cover.y));
}`)
      .replace('#include <dithering_fragment>', `#include <dithering_fragment>
if (uBandCount > 0) {
  vec3 fw = max(fwidth(vBodyPos), vec3(1e-5));
  float line = 0.0, casing = 0.0, inside = 0.0;
  for (int i = 0; i < ${MAX_BANDS}; i++) {
    if (i >= uBandCount) break;
    int ax = int(uBands[i].x + 0.5);
    float a = uBands[i].y, b = uBands[i].z, h = uHalf[ax], x = vBodyPos[ax];
    float d = 1e5; // distance to the outline, in device pixels
    float within = step(a, x) * step(x, b);
    if (abs(vBodyNormal[ax]) < 0.5) {
      // Side face: a line on each boundary, outside the slab unless that is off the cube.
      float px = fw[ax];
      float da = a <= -h + 1e-3 ? x - a : a - x;
      float db = b >= h - 1e-3 ? b - x : x - b;
      if (da >= 0.0) d = min(d, da / px);
      if (db >= 0.0) d = min(d, db / px);
      inside = max(inside, within);
    } else if ((vBodyNormal[ax] > 0.0 && b >= h - 1e-3) || (vBodyNormal[ax] < 0.0 && a <= -h + 1e-3)) {
      // End face of an outer layer: outline its perimeter.
      for (int k = 0; k < 3; k++) {
        if (k == ax) continue;
        d = min(d, (uHalf[k] - abs(vBodyPos[k])) / fw[k]);
      }
      inside = 1.0;
    }
    float core = 3.0 * uPixelRatio;
    line = max(line, 1.0 - smoothstep(core - 0.5, core + 0.5, d));
    casing = max(casing, 1.0 - smoothstep(core + 1.5 * uPixelRatio - 0.5, core + 1.5 * uPixelRatio + 0.5, d));
  }
  gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(1.0), inside * 0.22);
  gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(0.0), casing);
  gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(1.0, 0.16, 0.86), line);
}`);
  };
  return mat;
}

export function buildBigCubeObject(puzzle: Puzzle): PuzzleObject {
  const [X, Y, Z] = puzzle.def.dims!;
  const half = new THREE.Vector3(X / 2, Y / 2, Z / 2);
  const n = puzzle.stickers.length;
  const root = new THREE.Group();
  const radius = half.length();

  // One quad per cell, built in the XY plane facing +Z (a hair oversized so neighbours never
  // leave cracks); the material draws the gaps.
  const quad = new THREE.PlaneGeometry(1.002, 1.002);
  const bands = Array.from({ length: MAX_BANDS }, () => new THREE.Vector3());
  const uniforms = {
    uHalf: { value: half.clone() },
    uBands: { value: bands },
    uBandCount: { value: 0 },
    uPixelRatio: { value: Math.min(globalThis.devicePixelRatio || 1, 2) },
  };
  const stickerMat = stickerMaterial(uniforms);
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
    highlightGrips(grips) {
      const list = grips?.length ? layerBands(puzzle, grips).slice(0, MAX_BANDS) : [];
      list.forEach((l, i) => bands[i].set(l.axis, l.a, l.b));
      uniforms.uBandCount.value = list.length;
    },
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
      const { axis, a, b } = gripBand(puzzle, grip);
      const h = half.getComponent(axis);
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
