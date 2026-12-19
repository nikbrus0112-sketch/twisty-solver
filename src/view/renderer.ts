// Scene, camera, orbit controls and the render loop. Owned by Stage 2 (plan/stage2.md).
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { Puzzle } from '../engine';
import { buildPuzzleObject, type PuzzleObject } from './meshes';
import { buildBigCubeObject, useBigMesh } from './bigmesh';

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
  controls.enableDamping = true;
  controls.dampingFactor = 0.12;
  controls.rotateSpeed = 0.9;

  let current: PuzzleObject | null = null;
  const frameCbs: ((now: number) => void)[] = [];

  function resize() {
    const w = Math.max(1, container.clientWidth);
    const h = Math.max(1, container.clientHeight);
    renderer.setSize(w, h, false);
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    if (current) frame(current.radius, false);
  }

  let viewDir = new THREE.Vector3(0.62, 0.55, 1);

  function frame(radius: number, resetView: boolean) {
    // Distance so the bounding sphere fits the smaller of the two fields of view.
    const vfov = THREE.MathUtils.degToRad(camera.fov);
    const hfov = 2 * Math.atan(Math.tan(vfov / 2) * camera.aspect);
    const dist = (radius * 1.25) / Math.sin(Math.min(vfov, hfov) / 2);
    controls.minDistance = radius * 1.5;
    controls.maxDistance = dist * 3;
    if (resetView) {
      camera.position.copy(viewDir).normalize().multiplyScalar(dist);
      controls.target.set(0, 0, 0);
    } else {
      camera.position.setLength(Math.min(Math.max(camera.position.length(), controls.minDistance), controls.maxDistance));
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
    controls.update();
    renderer.render(scene, camera);
  }
  renderer.setAnimationLoop((now) => renderNow(now));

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
    onFrame(cb) {
      frameCbs.push(cb);
    },
    renderNow,
  };
}
