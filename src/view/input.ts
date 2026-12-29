// Keyboard and pointer-drag input that turns the puzzle. Owned by Stage 2 (plan/stage2.md).
import * as THREE from "three";
import type { Move, Puzzle, Vec3 } from "../engine";
import { cross, dot, sub } from "../engine";
import type { Renderer } from "./renderer";

export interface InputTarget {
  readonly puzzle: Puzzle;
  /** Request a turn (the app queues it on the animator). */
  turn(move: Move): void;
  /** The sticker under the pointer, or null when it leaves. */
  hover?(position: number | null): void;
  /** False while input should be ignored (e.g. during solve playback). */
  readonly inputEnabled: boolean;
}

/** Move for a key press: letter = outer grip, Shift = counter-clockwise, digit prefix = layer depth. */
export function keyToMove(
  puzzle: Puzzle,
  letter: string,
  shift: boolean,
  depth: number,
): Move | null {
  const L = letter.toUpperCase();
  const names = depth > 1 ? [`${depth}${L}`] : [L, letter.toLowerCase()];
  for (const name of names) {
    const g = puzzle.gripByName.get(name);
    if (g === undefined) continue;
    const o = puzzle.grips[g].order;
    return { grip: g, amount: o === 2 ? 1 : shift ? o - 1 : 1 };
  }
  return null;
}

/**
 * Pick the turn for a drag that starts on the sticker at `position` (hit point `hit`, world
 * coords) and moves along `dragDir` on screen. `project` maps world -> screen pixels.
 * Each candidate grip moves the hit point along normal × hit; the one whose screen motion
 * best lines up with the drag wins, and the drag's sign picks the direction.
 */
export function dragToMove(
  puzzle: Puzzle,
  position: number,
  hit: Vec3,
  dragDir: [number, number],
  project: (v: Vec3) => [number, number],
): Move | null {
  const s = puzzle.stickers[position];
  let best: { grip: number; score: number; sign: number } | null = null;
  const len = Math.hypot(dragDir[0], dragDir[1]) || 1;
  const dx = dragDir[0] / len;
  const dy = dragDir[1] / len;
  const p0 = project(hit);
  for (const g of puzzle.grips) {
    if (Math.abs(dot(g.normal, s.normal)) > 0.95) continue; // would spin the face we're touching
    if (!g.stickers.includes(position)) continue;
    // Tangent of a right-hand (counter-clockwise) rotation, flattened onto the sticker plane.
    let v = cross(g.normal, hit);
    v = sub(v, s.normal.map((n) => n * dot(v, s.normal)) as Vec3);
    const vl = Math.hypot(...v);
    if (vl < 1e-6) continue;
    const eps = 0.05 / vl;
    const p1 = project([
      hit[0] + v[0] * eps,
      hit[1] + v[1] * eps,
      hit[2] + v[2] * eps,
    ]);
    const sx = p1[0] - p0[0];
    const sy = p1[1] - p0[1];
    const sl = Math.hypot(sx, sy);
    if (sl < 1e-9) continue;
    const c = (sx * dx + sy * dy) / sl;
    // Prefer the grip closest to the sticker (inner slices win only when they contain it).
    if (!best || Math.abs(c) > best.score + 1e-6)
      best = { grip: g.index, score: Math.abs(c), sign: Math.sign(c) };
  }
  if (!best || best.score < 0.5) return null;
  const o = puzzle.grips[best.grip].order;
  if (o === 2) return { grip: best.grip, amount: 1 };
  // Dragging along the counter-clockwise tangent = amount -1.
  return { grip: best.grip, amount: best.sign > 0 ? o - 1 : 1 };
}

export function attachInput(view: Renderer, target: InputTarget): () => void {
  const canvas = view.canvas;
  const raycaster = new THREE.Raycaster();
  let depth = 0;
  let depthAt = 0;

  function onKey(e: KeyboardEvent) {
    const el = e.target as HTMLElement | null;
    if (
      el &&
      (el.tagName === "INPUT" ||
        el.tagName === "TEXTAREA" ||
        el.tagName === "SELECT" ||
        el.isContentEditable)
    )
      return;
    if (e.ctrlKey || e.metaKey || e.altKey || !target.inputEnabled) return;
    const now = performance.now();
    const digit = /^Digit(\d)$/.exec(e.code);
    if (digit && !e.shiftKey) {
      // Digits typed close together build a number, so big cubes can reach layer 12 or 50.
      depth =
        now - depthAt < 1000 ? depth * 10 + Number(digit[1]) : Number(digit[1]);
      depthAt = now;
      return;
    }
    const letter = /^Key([A-Z])$/.exec(e.code);
    if (!letter) return;
    const d = now - depthAt < 2000 ? depth : 0;
    depth = 0;
    const m = keyToMove(target.puzzle, letter[1], e.shiftKey, d);
    if (m) {
      e.preventDefault();
      target.turn(m);
    }
  }

  function project(v: Vec3): [number, number] {
    const p = new THREE.Vector3(...v).project(view.camera);
    const r = canvas.getBoundingClientRect();
    return [((p.x + 1) / 2) * r.width, ((1 - p.y) / 2) * r.height];
  }

  let drag: {
    id: number;
    position: number;
    hit: Vec3;
    x: number;
    y: number;
    done: boolean;
  } | null = null;

  /** The sticker under the pointer and the point hit, or null off the puzzle. */
  function stickerAt(e: PointerEvent): { position: number | undefined; point: Vec3 } | null {
    if (!view.current) return null;
    const r = canvas.getBoundingClientRect();
    const ndc = new THREE.Vector2(
      ((e.clientX - r.left) / r.width) * 2 - 1,
      -((e.clientY - r.top) / r.height) * 2 + 1,
    );
    raycaster.setFromCamera(ndc, view.camera);
    let position: number | undefined;
    let point: Vec3;
    if (view.current.pick) {
      // Big puzzles: no per-piece meshes; the object finds the sticker itself.
      const p = view.current.pick(raycaster.ray);
      if (!p) return null;
      position = p.position;
      point = p.point;
    } else {
      const hits = raycaster.intersectObjects(view.current.pieceGroups, true);
      if (!hits.length) return null;
      const h = hits[0];
      point = [h.point.x, h.point.y, h.point.z];
      position = h.object.userData.position as number | undefined;
      if (position === undefined && h.face) {
        // The dark gap around a sticker: use the piece's sticker on the face that was hit.
        const n = h.face.normal;
        const pieceIndex = view.current.pieceGroups.indexOf(
          h.object.parent as THREE.Group,
        );
        let best = 0.9;
        for (const sid of pieceIndex >= 0
          ? target.puzzle.pieces[pieceIndex].stickers
          : []) {
          const d = dot(target.puzzle.stickers[sid].normal, [n.x, n.y, n.z]);
          if (d > best) {
            best = d;
            position = sid;
          }
        }
      }
    }
    return { position, point };
  }

  function onDown(e: PointerEvent) {
    // Alt-drag (and right-drag) always looks around, even when zoomed in so far there is no background.
    if (e.button !== 0 || e.altKey || !target.inputEnabled || !view.current) return;
    const under = stickerAt(e);
    if (!under) return; // empty space: let the camera orbit
    const { position, point } = under;
    if (position === undefined) return; // an unstickered side: orbit instead
    drag = {
      id: e.pointerId,
      position,
      hit: point,
      x: e.clientX,
      y: e.clientY,
      done: false,
    };
    view.controls.enabled = false;
    setHover(null);
    canvas.setPointerCapture(e.pointerId);
    e.stopImmediatePropagation();
  }

  let hovered: number | null = null;
  function setHover(position: number | null) {
    if (position === hovered) return;
    hovered = position;
    target.hover?.(position);
  }
  function onHover(e: PointerEvent) {
    if (e.buttons) return setHover(null);
    setHover(stickerAt(e)?.position ?? null);
  }
  const onLeave = () => setHover(null);

  function onMove(e: PointerEvent) {
    if (!drag) return onHover(e);
    if (!drag || drag.done || e.pointerId !== drag.id) return;
    const dx = e.clientX - drag.x;
    const dy = e.clientY - drag.y;
    if (Math.hypot(dx, dy) < 12) return;
    drag.done = true;
    const m = dragToMove(
      target.puzzle,
      drag.position,
      drag.hit,
      [dx, dy],
      project,
    );
    if (m) target.turn(m);
  }

  function onUp(e: PointerEvent) {
    if (!drag || e.pointerId !== drag.id) return;
    drag = null;
    view.controls.enabled = true;
  }

  window.addEventListener("keydown", onKey);
  // Capture phase so we see the press before OrbitControls and can keep it from orbiting.
  canvas.addEventListener("pointerdown", onDown, { capture: true });
  canvas.addEventListener("pointermove", onMove);
  canvas.addEventListener("pointerup", onUp);
  canvas.addEventListener("pointercancel", onUp);
  canvas.addEventListener("pointerleave", onLeave);
  return () => {
    window.removeEventListener("keydown", onKey);
    canvas.removeEventListener("pointerdown", onDown, { capture: true });
    canvas.removeEventListener("pointermove", onMove);
    canvas.removeEventListener("pointerup", onUp);
    canvas.removeEventListener("pointercancel", onUp);
    canvas.removeEventListener("pointerleave", onLeave);
  };
}
