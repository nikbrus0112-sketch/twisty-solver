// Scene, camera, orbit controls and the render loop. Owned by Stage 2 (plan/stage2.md).
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { Puzzle } from '../engine';
import { buildPuzzleObject, type PuzzleObject } from './meshes';
import { buildBigCubeObject, useBigMesh } from './bigmesh';

export type ViewName = 'home' | 'F' | 'B' | 'R' | 'L' | 'U' | 'D';

export interface Renderer {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  readonly controls: OrbitControls;
  readonly canvas: HTMLCanvasElement;
  /** Currently shown puzzle object, if any. */
  readonly current: PuzzleObject | null;
  /** Replace the shown puzzle and frame the camera on it. */
  showPuzzle(puzzle: Puzzle): PuzzleObject;
  /** Swing smoothly to look head-on at a face ('home' = the default 3/4 view), recentred. */
  setView(name: ViewName): void;
  /** Pixels at the bottom covered by an overlay: the puzzle is framed in the space above. */
  setBottomInset(px: number): void;
  /** Scale the viewing distance; below 1 zooms in. */
  zoomBy(factor: number): void;
  /** Called every frame before rendering, with a timestamp in ms. */
  onFrame(cb: (now: number) => void): void;
  /** Render one frame now (used by tests that stop the loop). */
  renderNow(now?: number): void;
}

export function createRenderer(container: HTMLElement): Renderer {
  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: false });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  container.appendChild(renderer.domElement);
  const canvas = renderer.domElement;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x1d2026);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x404050, 1.6));
  const key = new THREE.DirectionalLight(0xffffff, 1.6);
  key.position.set(3, 5, 4);
  scene.add(key);
  const fill = new THREE.DirectionalLight(0xffffff, 0.6);
  fill.position.set(-4, -2, -3);
  scene.add(fill);

  const camera = new THREE.PerspectiveCamera(35, 1, 0.1, 1000);
  // Keep the lights fixed relative to the camera so every side looks lit when orbiting.
  scene.add(camera);
  camera.add(key);
  camera.add(fill);
  key.position.set(2, 3, 1);
  fill.position.set(-3, -1, 0);

  const controls = new OrbitControls(camera, canvas);
  controls.enablePan = false;
  controls.mouseButtons.RIGHT = THREE.MOUSE.ROTATE;
  controls.enableDamping = true;
  controls.dampingFactor = 0.12;
  controls.rotateSpeed = 0.9;

  let current: PuzzleObject | null = null;
  let bottomInset = 0;
  const frameCbs: ((now: number) => void)[] = [];

  function resize() {
    const w = Math.max(1, container.clientWidth);
    const h = Math.max(1, container.clientHeight);
    renderer.setSize(w, h, false);
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    camera.aspect = w / h;
    applyInset(w, h);
    if (current) frame(current.radius, false);
  }

  /** Shift the picture up by half the covered strip (picking follows the projection). */
  function applyInset(w: number, h: number) {
    if (bottomInset) camera.setViewOffset(w, h, 0, bottomInset / 2, w, h);
    else camera.clearViewOffset();
    camera.updateProjectionMatrix();
  }

  let viewDir = new THREE.Vector3(0.62, 0.55, 1);
  /** Distance at which the whole puzzle fits. */
  let homeDist = 10;
  /** Set for big cubes and cuboids, which can be zoomed in close: half their size. */
  let box: THREE.Vector3 | null = null;
  /** Closest allowed distance to the surface of a big puzzle (about 8 stickers across). */
  let surfaceMin = 1;
  const lastDir = new THREE.Vector3();
  const offset = new THREE.Vector3();

  interface Pose {
    target: THREE.Vector3;
    at: THREE.Spherical;
  }
  let tween: { from: Pose; to: Pose; start: number | null } | null = null;

  const currentPose = (): Pose => ({
    target: controls.target.clone(),
    at: new THREE.Spherical().setFromVector3(offset.copy(camera.position).sub(controls.target)),
  });

  function applyPose(p: Pose) {
    controls.target.copy(p.target);
    camera.position.setFromSpherical(p.at).add(p.target);
    camera.lookAt(p.target);
  }

  /** Stop leftover orbit momentum so it can't disturb a programmatic move. */
  function settle() {
    controls.enableDamping = false;
    controls.update();
    controls.enableDamping = true;
  }

  /** Distance from `from` (inside the box) to where direction `dir` leaves the box. */
  function exitDistance(from: THREE.Vector3, dir: THREE.Vector3, half: THREE.Vector3): number {
    let t = Infinity;
    for (let a = 0; a < 3; a++) {
      const d = dir.getComponent(a);
      if (Math.abs(d) < 1e-9) continue;
      t = Math.min(t, (half.getComponent(a) - Math.sign(d) * from.getComponent(a)) / Math.abs(d));
    }
    return Math.max(0, t);
  }

  /**
   * Pose after zooming by `factor`. Zooming in toward a surface point keeps it where it is on
   * screen; zooming out brings the pivot back to the centre, fully there at the fitting distance.
   */
  function zoomed(from: Pose, factor: number, pivot: THREE.Vector3 | null): Pose {
    const r = from.at.radius;
    const dir = new THREE.Vector3().setFromSpherical(from.at).normalize();
    let target = from.target.clone();
    let radius = r * factor;
    if (box && factor < 1 && pivot) {
      const cam = from.target.clone().addScaledVector(dir, r);
      const f = Math.min(1, Math.max(factor, surfaceMin / cam.distanceTo(pivot)));
      target = pivot.clone().lerp(from.target, f);
      radius = r * f;
    } else if (factor > 1) {
      target.multiplyScalar(r < homeDist ? Math.max(0, (homeDist - radius) / (homeDist - r)) : 0);
    }
    const min = box ? Math.min(controls.maxDistance, exitDistance(target, dir, box) + surfaceMin) : controls.minDistance;
    const at = from.at.clone();
    at.radius = Math.min(controls.maxDistance, Math.max(Math.min(min, box ? r : min), radius));
    return { target, at };
  }

  function step(now: number) {
    if (!tween) return;
    tween.start ??= now;
    const t = Math.min(1, Math.max(0, (now - tween.start) / 350));
    const e = t * t * (3 - 2 * t);
    const { from, to } = tween;
    let dTheta = to.at.theta - from.at.theta;
    dTheta = Math.atan2(Math.sin(dTheta), Math.cos(dTheta));
    applyPose({
      target: from.target.clone().lerp(to.target, e),
      at: new THREE.Spherical(
        from.at.radius + (to.at.radius - from.at.radius) * e,
        from.at.phi + (to.at.phi - from.at.phi) * e,
        from.at.theta + dTheta * e,
      ),
    });
    if (t >= 1) tween = null;
  }

  /** Keep a big puzzle's camera outside it, its near plane in front, and the pivot sensible. */
  function fitClose() {
    if (!box) return;
    offset.copy(camera.position).sub(controls.target);
    const r = offset.length();
    const dir = offset.normalize();
    // Orbiting away from a zoomed-in spot brings the pivot back to the centre.
    const turned = lastDir.lengthSq() ? lastDir.angleTo(dir) : 0;
    lastDir.copy(dir);
    if (!tween && turned > 1e-4) controls.target.multiplyScalar(Math.max(0, 1 - 2 * turned));
    const exit = exitDistance(controls.target, dir, box);
    controls.minDistance = Math.min(homeDist, exit + surfaceMin);
    if (!tween) camera.position.copy(controls.target).addScaledVector(dir, Math.max(r, controls.minDistance));
    // Slower orbiting up close, so a drag doesn't fling the surface past.
    controls.rotateSpeed = 0.9 * Math.min(1, Math.max(0.06, (r - exit) / (homeDist - box.x)));
    const gap = offset.copy(camera.position).clamp(box.clone().negate(), box).distanceTo(camera.position);
    camera.near = Math.max(0.1, Math.min(homeDist / 50, gap * 0.4));
    camera.updateProjectionMatrix();
  }

  function frame(radius: number, resetView: boolean) {
    // Distance so the bounding sphere fits the smaller of the two fields of view.
    const vfov = THREE.MathUtils.degToRad(camera.fov);
    const hfov = 2 * Math.atan(Math.tan(vfov / 2) * camera.aspect);
    const height = Math.max(1, container.clientHeight);
    const usable = 2 * Math.atan(Math.tan(vfov / 2) * Math.max(0.4, (height - bottomInset) / height));
    // A little less margin when space is short, so the puzzle shrinks no more than it must.
    const dist = (radius * (bottomInset ? 1.1 : 1.25)) / Math.sin(Math.min(usable, hfov) / 2);
    homeDist = dist;
    controls.minDistance = radius * 1.5;
    controls.maxDistance = dist * 3;
    surfaceMin = 8 / (2 * Math.tan(vfov / 2) * Math.min(1, camera.aspect));
    if (resetView) {
      tween = null;
      lastDir.set(0, 0, 0);
      controls.rotateSpeed = 0.9;
      settle();
      camera.position.copy(viewDir).normalize().multiplyScalar(dist);
      controls.target.set(0, 0, 0);
    } else {
      offset.copy(camera.position).sub(controls.target);
      const min = box ? surfaceMin : controls.minDistance;
      offset.setLength(Math.min(Math.max(offset.length(), min), controls.maxDistance));
      camera.position.copy(controls.target).add(offset);
    }
    camera.near = dist / 50;
    camera.far = dist * 10;
    camera.updateProjectionMatrix();
    controls.update();
  }

  new ResizeObserver(resize).observe(container);
  resize();

  function renderNow(now = performance.now()) {
    for (const cb of frameCbs) cb(now);
    step(now);
    fitClose();
    controls.update();
    // The lights sit near the camera, so a face seen head-on would wash out: ease them off there.
    offset.copy(camera.position).sub(controls.target).normalize();
    const facing = Math.max(Math.abs(offset.x), Math.abs(offset.y), Math.abs(offset.z));
    const dim = 1 - 0.45 * THREE.MathUtils.smoothstep(facing, 0.8, 1);
    key.intensity = 1.6 * dim;
    fill.intensity = 0.6 * dim;
    renderer.render(scene, camera);
  }
  renderer.setAnimationLoop((now) => renderNow(now));

  // Dragging or scrolling takes over from a running swing.
  controls.addEventListener('start', () => (tween = null));

  // Big puzzles: the wheel zooms toward the point under the cursor.
  const raycaster = new THREE.Raycaster();
  canvas.addEventListener(
    'wheel',
    (e) => {
      if (!box || !controls.enabled) return;
      e.preventDefault();
      e.stopImmediatePropagation(); // OrbitControls would zoom toward the centre
      tween = null;
      settle();
      const rect = canvas.getBoundingClientRect();
      raycaster.setFromCamera(
        new THREE.Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, 1 - ((e.clientY - rect.top) / rect.height) * 2),
        camera,
      );
      const hit = raycaster.ray.intersectBox(new THREE.Box3(box.clone().negate(), box), new THREE.Vector3());
      const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 100 : 1;
      // Pinching a trackpad arrives as ctrl+wheel with small deltas.
      const delta = e.deltaY * unit * (e.ctrlKey ? 8 : 1);
      applyPose(zoomed(currentPose(), Math.exp(Math.max(-200, Math.min(200, delta)) * 0.0015), hit));
    },
    { capture: true, passive: false },
  );

  return {
    renderer,
    scene,
    camera,
    controls,
    canvas,
    get current() {
      return current;
    },
    showPuzzle(puzzle) {
      if (current) {
        scene.remove(current.root);
        current.dispose();
      }
      current = useBigMesh(puzzle) ? buildBigCubeObject(puzzle) : buildPuzzleObject(puzzle);
      box = useBigMesh(puzzle) ? new THREE.Vector3(...puzzle.def.dims!).multiplyScalar(0.5) : null;
      // Start a bit above, front-right, where two or three faces show evenly.
      viewDir =
        puzzle.def.family === 'pyraminx'
          ? new THREE.Vector3(0.82, -0.2, 0.47)
          : puzzle.def.family === 'megaminx'
            ? new THREE.Vector3(0.45, 0.8, 1)
            : new THREE.Vector3(0.62, 0.55, 1);
      scene.add(current.root);
      frame(current.radius, true);
      return current;
    },
    setView(name) {
      if (!current) return;
      settle();
      // U and D are tipped a hair toward F so the screen orientation is fixed.
      const dirs: Record<ViewName, THREE.Vector3> = {
        home: viewDir.clone(),
        F: new THREE.Vector3(0, 0, 1),
        B: new THREE.Vector3(0, 0, -1),
        R: new THREE.Vector3(1, 0, 0),
        L: new THREE.Vector3(-1, 0, 0),
        U: new THREE.Vector3(0, 1, 1e-4),
        D: new THREE.Vector3(0, -1, 1e-4),
      };
      const at = new THREE.Spherical().setFromVector3(dirs[name].normalize().multiplyScalar(homeDist));
      tween = { from: currentPose(), to: { target: new THREE.Vector3(), at }, start: null };
    },
    zoomBy(factor) {
      if (!current) return;
      settle();
      tween = { from: currentPose(), to: zoomed(tween?.to ?? currentPose(), factor, null), start: null };
    },
    setBottomInset(px) {
      if (px === bottomInset) return;
      bottomInset = px;
      applyInset(Math.max(1, container.clientWidth), Math.max(1, container.clientHeight));
      if (!current) return;
      const before = homeDist;
      // Someone zoomed in stays where they are; otherwise keep the whole puzzle in view.
      offset.copy(camera.position).sub(controls.target);
      const wasFitted = offset.length() >= before * 0.95;
      const scale = offset.length() / before;
      frame(current.radius, false);
      if (wasFitted) camera.position.copy(controls.target).add(offset.setLength(homeDist * scale));
      tween = null;
    },
    onFrame(cb) {
      frameCbs.push(cb);
    },
    renderNow,
  };
}
