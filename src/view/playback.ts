// Solve playback: steps through a solution with play/pause/step/seek and a speed setting.
// Owned by Stage 5 (plan/stage5.md). Pure bookkeeping; the actual animation is done by a Driver.
import { type Move, type Puzzle, type State, applyMoveInPlace, invertMove } from '../engine';

/** Memory for stored in-between states; long solutions keep one every few moves and replay the rest. */
const CHECKPOINT_BYTES = 64e6;
/** Solutions up to this long have their checkpoints worked out at once. */
const EAGER_CHECKPOINTS = 5000;
import type { SolveStage } from '../solver/types';

/** What playback needs from the 3D view. */
export interface PlaybackDriver {
  /** Animate one move, then commit it to the shown state. Resolves true when committed, false if interrupted. */
  animate(move: Move): Promise<boolean>;
  /** Stop any running animation without committing it. */
  stop(): void;
  /** Show this state immediately. */
  show(state: State): void;
  /** Animation speed multiplier (Infinity = instant). */
  setSpeed(speed: number): void;
}

export interface PlaybackEvents {
  /** Called whenever index or playing changes. */
  onChange?: (pb: Playback) => void;
}

/** Speeds offered by the slider. Infinity means no animation. */
export const SPEEDS = [0.25, 0.5, 1, 1.5, 2, 3, 5, 8, 12, 20, 40, 100, 300, 1000, Infinity];

export function speedLabel(s: number): string {
  return Number.isFinite(s) ? `${s}×` : 'Instant';
}

export class Playback {
  /** checkpoints[j] = state after the first j·every moves. */
  private readonly checkpoints: State[] = [];
  private readonly every: number;
  /** Last state worked out by stateAt (playback mostly moves one step at a time). */
  private cache: { i: number; s: State } | null = null;
  private readonly tmp: State;
  private _index = 0;
  private _playing = false;
  /** Bumped on every interruption so stale async loops stop. */
  private generation = 0;
  private _speed = 1;

  constructor(
    readonly puzzle: Puzzle,
    readonly start: State,
    readonly moves: Move[],
    readonly stages: SolveStage[],
    private readonly driver: PlaybackDriver,
    private readonly events: PlaybackEvents = {},
  ) {
    this.every = Math.max(1, Math.ceil((moves.length * start.length * 2) / CHECKPOINT_BYTES));
    this.tmp = new Uint16Array(start.length);
    this.cur = start.slice() as State;
    this.checkpoints.push(start.slice() as State);
    // Working through a huge solution here would freeze the page just as it appears, so long ones
    // are done in short slices afterwards (or on demand, if a seek gets there first).
    if (moves.length <= EAGER_CHECKPOINTS) this.build(moves.length);
    else this.buildSlice();
    driver.setSpeed(this._speed);
  }

  /** State after the first `built` moves, from which the next checkpoints are worked out. */
  private readonly cur: State;
  private built = 0;
  private detached = false;
  private whenReady: (() => void)[] = [];

  /** Resolves once every checkpoint is worked out, so jumping anywhere is quick. */
  ready(): Promise<void> {
    if (this.built >= this.moves.length) return Promise.resolve();
    return new Promise((resolve) => this.whenReady.push(resolve));
  }

  private build(upTo: number) {
    for (; this.built < upTo; this.built++) {
      applyMoveInPlace(this.puzzle, this.cur, this.moves[this.built], this.tmp);
      if ((this.built + 1) % this.every === 0) this.checkpoints.push(this.cur.slice() as State);
    }
  }

  private buildSlice() {
    setTimeout(() => {
      if (this.detached) return;
      const until = performance.now() + 8;
      while (this.built < this.moves.length && performance.now() < until) this.build(Math.min(this.moves.length, this.built + 500));
      if (this.built < this.moves.length) this.buildSlice();
      else this.whenReady.splice(0).forEach((done) => done());
    });
  }

  /** Number of moves applied so far (0..moves.length). */
  get index(): number {
    return this._index;
  }
  get playing(): boolean {
    return this._playing;
  }
  get done(): boolean {
    return this._index >= this.moves.length;
  }
  get speed(): number {
    return this._speed;
  }
  /** State the puzzle should show at the current index. */
  get state(): State {
    return this.stateAt(this._index);
  }
  /** State after the first i moves. Treat it as read-only. */
  stateAt(i: number): State {
    i = Math.max(0, Math.min(this.moves.length, i));
    this.build(Math.min(i, this.moves.length));
    if (this.every === 1) return this.checkpoints[i];
    if (this.cache && this.cache.i === i) return this.cache.s;
    const j = Math.floor(i / this.every);
    let from = j * this.every;
    let s: State;
    if (this.cache && this.cache.i >= from && this.cache.i <= i) {
      from = this.cache.i;
      s = this.cache.s;
    } else s = this.checkpoints[j].slice() as State;
    for (let k = from; k < i; k++) applyMoveInPlace(this.puzzle, s, this.moves[k], this.tmp);
    this.cache = { i, s };
    return s;
  }

  /** Stage containing the next move to play (or the last stage when done). */
  get currentStage(): SolveStage | undefined {
    const i = Math.min(this._index, this.moves.length - 1);
    return this.stages.find((s) => i >= s.start && i < s.end);
  }

  setSpeed(speed: number): void {
    this._speed = speed;
    this.driver.setSpeed(speed);
    // "Instant" while playing means go to the end. Leaving the loop running would queue every
    // remaining turn at once (180,000 on a big cube) and freeze the page.
    if (!Number.isFinite(speed) && this.loop) this.seek(this.moves.length);
  }

  /** Play from the current index to the end. */
  play(): Promise<void> {
    if (this._playing) return this.loop ?? Promise.resolve();
    if (this.done) this.seek(0);
    if (!Number.isFinite(this._speed)) {
      this.seek(this.moves.length);
      return Promise.resolve();
    }
    this.interruptAnimation();
    this._playing = true;
    return this.runTo(this.moves.length);
  }

  /** Stop playing; the turn in progress snaps back and the view shows the current index. */
  pause(): void {
    if (!this._playing && this.loop === null) return;
    this.interrupt();
    this.changed();
  }

  /** One move forward. Quick repeated clicks add up instead of cancelling each other. */
  stepForward(): Promise<void> {
    return this.step(1);
  }

  /** One move back, animated. Quick repeated clicks add up. */
  stepBack(): Promise<void> {
    return this.step(-1);
  }

  private step(dir: 1 | -1): Promise<void> {
    if (this._playing) this.interrupt();
    const base = this.loop ? this.target : this._index;
    const t = Math.max(0, Math.min(this.moves.length, base + dir));
    if (!Number.isFinite(this._speed)) {
      this.seek(t);
      return Promise.resolve();
    }
    return this.runTo(t);
  }

  private target = 0;
  private loop: Promise<void> | null = null;

  /** Animate from the current index toward `target`; a running loop just picks up the new target. */
  private runTo(target: number): Promise<void> {
    this.target = target;
    if (this.loop) return this.loop;
    const gen = this.generation;
    this.changed();
    const run = async () => {
      while (gen === this.generation && this._index !== this.target) {
        const forward = this.target > this._index;
        let ok: boolean;
        if (forward) {
          // At high speed several turns fit in one frame: keep a window of turns queued so speed
          // isn't capped by the frame rate.
          const inflight: Promise<boolean>[] = [];
          let next = this._index;
          ok = true;
          while (gen === this.generation && this._index < this.target) {
            while (inflight.length < (this._playing ? this.batchSize() : 1) && next < this.target) inflight.push(this.driver.animate(this.moves[next++]));
            if (!(await inflight.shift()!) || gen !== this.generation) {
              ok = false;
              break;
            }
            this._index++;
            this.changed();
          }
          if (!ok) break;
          continue;
        } else {
          ok = await this.driver.animate(invertMove(this.puzzle, this.moves[this._index - 1]));
          if (ok && gen === this.generation) {
            this._index--;
            this.changed();
          }
        }
        if (!ok) break;
      }
      if (gen === this.generation) {
        this.loop = null;
        this._playing = false;
        this.changed();
      }
    };
    this.loop = run();
    return this.loop;
  }

  /** Moves queued at once while playing: 1 at normal speeds, more when turns are shorter than a frame. */
  private batchSize(): number {
    return this._speed >= 5 ? Math.ceil(this._speed / 2) : 1;
  }

  /** Jump to after `i` moves without animation. */
  seek(i: number): void {
    this.interrupt();
    this.seekInternal(i);
  }

  /** Stop for good (e.g. the user turned the puzzle by hand). The view keeps whatever it shows. */
  detach(): void {
    this.detached = true;
    this.interruptAnimation();
  }

  private seekInternal(i: number) {
    this._index = Math.max(0, Math.min(this.moves.length, i));
    this.driver.show(this.stateAt(this._index));
    this.changed();
  }

  private interruptAnimation() {
    this.generation++;
    this.loop = null;
    this._playing = false;
    this.driver.stop();
  }

  private interrupt() {
    this.interruptAnimation();
    this.driver.show(this.stateAt(this._index));
  }

  private changed() {
    this.events.onChange?.(this);
  }
}
