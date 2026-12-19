// Solve playback: steps through a solution with play/pause/step/seek and a speed setting.
// Owned by Stage 5 (plan/stage5.md). Pure bookkeeping; the actual animation is done by a Driver.
import { type Move, type Puzzle, type State, applyMove, invertMove } from '../engine';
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
export const SPEEDS = [0.25, 0.5, 1, 1.5, 2, 3, 5, 8, 12, 20, Infinity];

export function speedLabel(s: number): string {
  return Number.isFinite(s) ? `${s}×` : 'Instant';
}

export class Playback {
  /** prefix[i] = state after the first i moves. */
  private readonly prefix: State[];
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
    this.prefix = [start];
    for (const m of moves) this.prefix.push(applyMove(puzzle, this.prefix[this.prefix.length - 1], m));
    driver.setSpeed(this._speed);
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
    return this.prefix[this._index];
  }
  stateAt(i: number): State {
    return this.prefix[Math.max(0, Math.min(this.moves.length, i))];
  }

  /** Stage containing the next move to play (or the last stage when done). */
  get currentStage(): SolveStage | undefined {
    const i = Math.min(this._index, this.moves.length - 1);
    return this.stages.find((s) => i >= s.start && i < s.end);
  }

  setSpeed(speed: number): void {
    this._speed = speed;
    this.driver.setSpeed(speed);
  }

  /** Play from the current index to the end. */
  async play(): Promise<void> {
    if (this._playing) return;
    if (this.done) this.seek(0);
    const gen = ++this.generation;
    this._playing = true;
    this.changed();
    while (gen === this.generation && !this.done) {
      if (!Number.isFinite(this._speed)) {
        // Instant: jump straight to the end.
        this.seekInternal(this.moves.length);
        break;
      }
      const ok = await this.driver.animate(this.moves[this._index]);
      if (gen !== this.generation) return;
      if (!ok) break;
      this._index++;
      this.changed();
    }
    if (gen === this.generation) {
      this._playing = false;
      this.changed();
    }
  }

  /** Stop playing; the turn in progress snaps back and the view shows the current index. */
  pause(): void {
    if (!this._playing) return;
    this.interrupt();
    this.changed();
  }

  /** Play exactly one move forward. */
  async stepForward(): Promise<void> {
    this.interrupt();
    if (this.done) return this.changed();
    const gen = this.generation;
    if (!Number.isFinite(this._speed)) return this.seek(this._index + 1);
    const ok = await this.driver.animate(this.moves[this._index]);
    if (gen !== this.generation || !ok) return;
    this._index++;
    this.changed();
  }

  /** Undo one move, animated. */
  async stepBack(): Promise<void> {
    this.interrupt();
    if (this._index === 0) return this.changed();
    const gen = this.generation;
    if (!Number.isFinite(this._speed)) return this.seek(this._index - 1);
    const ok = await this.driver.animate(invertMove(this.puzzle, this.moves[this._index - 1]));
    if (gen !== this.generation || !ok) return;
    this._index--;
    this.changed();
  }

  /** Jump to after `i` moves without animation. */
  seek(i: number): void {
    this.interrupt();
    this.seekInternal(i);
  }

  /** Stop for good (e.g. the user turned the puzzle by hand). The view keeps whatever it shows. */
  detach(): void {
    this.generation++;
    this._playing = false;
    this.driver.stop();
  }

  private seekInternal(i: number) {
    this._index = Math.max(0, Math.min(this.moves.length, i));
    this.driver.show(this.prefix[this._index]);
    this.changed();
  }

  private interrupt() {
    this.generation++;
    this._playing = false;
    this.driver.stop();
    this.driver.show(this.prefix[this._index]);
  }

  private changed() {
    this.events.onChange?.(this);
  }
}
