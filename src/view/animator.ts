// Animated turn queue: rotates the pieces of a grip, then commits the move to the state.
// Owned by Stage 2 (plan/stage2.md). Stage 5 (playback) drives it through this API.
import * as THREE from 'three';
import type { Move, Puzzle } from '../engine';
import type { PuzzleObject } from './meshes';

export interface AnimatorOptions {
  /** Milliseconds for one quarter-ish turn at speed 1. */
  baseMs?: number;
}

interface Running {
  move: Move;
  groups: THREE.Object3D[];
  axis: THREE.Vector3;
  angle: number;
  start: number;
  duration: number;
}

/** Signed step count to animate: the short way round (amount 3 of 4 turns -1 step). */
export function shortestSteps(amount: number, order: number): number {
  const a = ((amount % order) + order) % order;
  return a > order / 2 ? a - order : a;
}

export class Animator {
  private queue: Move[] = [];
  private running: Running | null = null;
  private puzzle: Puzzle | null = null;
  private obj: PuzzleObject | null = null;
  private readonly baseMs: number;
  private idleWaiters: (() => void)[] = [];
  private readonly q = new THREE.Quaternion();
  private wasBusy = false;

  /** Speed multiplier: 2 = twice as fast. Infinity = no animation. */
  speed = 1;
  /** When false, a long queue speeds turns up (for hand turning); solve playback sets true to keep speed exact. */
  steady = false;
  /** Called when a move finishes animating; apply it to the state and recolor here. */
  onCommit: (move: Move) => void = () => {};
  /** Called when the queue becomes empty. */
  onIdle: () => void = () => {};

  constructor(opts: AnimatorOptions = {}) {
    this.baseMs = opts.baseMs ?? 220;
  }

  /** Point the animator at a new puzzle; drops anything queued. */
  attach(puzzle: Puzzle, obj: PuzzleObject): void {
    this.clear();
    this.puzzle = puzzle;
    this.obj = obj;
  }

  get busy(): boolean {
    return this.running !== null || this.queue.length > 0;
  }

  get pending(): number {
    return this.queue.length + (this.running ? 1 : 0);
  }

  enqueue(moves: Move | Move[]): void {
    const list = Array.isArray(moves) ? moves : [moves];
    if (list.length === 0) return;
    this.queue.push(...list);
    this.wasBusy = true;
  }

  /** Drop queued moves. The running turn snaps back without committing. */
  clear(): void {
    this.queue = [];
    if (this.running) {
      for (const g of this.running.groups) g.quaternion.identity();
      if (this.running.groups.length) this.obj?.endTurn?.();
      this.running = null;
    }
    this.flushIdle();
  }

  /** Finish everything now: commit the running and queued moves without animation. */
  finish(): void {
    if (this.running) this.complete();
    while (this.queue.length) this.onCommit(this.queue.shift()!);
    this.flushIdle();
  }

  /** Resolves when the queue is empty. */
  whenIdle(): Promise<void> {
    if (!this.busy) return Promise.resolve();
    return new Promise((r) => this.idleWaiters.push(r));
  }

  /** Advance the animation; call once per frame. */
  tick(now: number): void {
    if (!this.puzzle || !this.obj) return;
    // Start time for the next turn: the end of the previous one when it finished during this
    // frame, so several short turns can complete in one frame instead of one per frame.
    let startAt = now;
    for (let guard = 0; guard < 10000; guard++) {
      if (!this.running) {
        const move = this.queue.shift();
        if (!move) break;
        this.begin(move, startAt);
      }
      const r = this.running!;
      const t = r.duration <= 0 ? 1 : (now - r.start) / r.duration;
      if (t >= 1) {
        this.complete();
        startAt = r.duration > 0 ? Math.min(now, r.start + r.duration) : now;
        continue;
      }
      const e = t * t * (3 - 2 * t);
      this.q.setFromAxisAngle(r.axis, r.angle * e);
      for (const g of r.groups) g.quaternion.copy(this.q);
      break;
    }
    if (!this.busy) this.flushIdle();
  }

  private begin(move: Move, now: number) {
    const p = this.puzzle!;
    const grip = p.grips[move.grip];
    const steps = shortestSteps(move.amount, grip.order);
    // Engine amount 1 = clockwise seen from outside = negative right-hand angle about the normal.
    const angle = (-2 * Math.PI * steps) / grip.order;
    const backlog = this.queue.length;
    const fraction = Math.min(1, Math.abs(angle) / (Math.PI / 2));
    const duration = Number.isFinite(this.speed)
      ? ((this.baseMs * (0.6 + 0.4 * fraction)) / this.speed) / (this.steady ? 1 : 1 + Math.min(backlog, 20) * 0.15)
      : 0;
    // Instant turns skip the visual setup entirely: they commit in this same tick.
    const obj = this.obj!;
    let groups: THREE.Object3D[] = [];
    // Turns shorter than a couple of milliseconds can't be seen; skip their visual setup.
    if (duration > 2) {
      if (obj.beginTurn) groups = obj.beginTurn(move.grip);
      else {
        obj.showInner(true);
        groups = grip.pieces.map((i) => obj.pieceGroups[i]);
      }
    }
    this.running = {
      move,
      groups,
      axis: new THREE.Vector3(...grip.normal).normalize(),
      angle,
      start: now,
      duration,
    };
  }

  private complete() {
    const r = this.running!;
    for (const g of r.groups) g.quaternion.identity();
    if (r.groups.length) this.obj?.endTurn?.();
    this.running = null;
    this.onCommit(r.move);
  }

  private flushIdle() {
    if (this.busy || !this.wasBusy) return;
    this.obj?.showInner(false);
    this.wasBusy = false;
    const w = this.idleWaiters;
    this.idleWaiters = [];
    this.onIdle();
    w.forEach((f) => f());
  }
}
