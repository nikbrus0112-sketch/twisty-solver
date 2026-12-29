// Sound effects, synthesized with Web Audio (no audio files): a click per turn (with a note that
// climbs as a solution plays), a rattle for scrambling and a chime when the puzzle becomes solved.

/** Fastest click rate. Playback can commit thousands of turns a second; more than this is just noise. */
export const MIN_CLICK_GAP_MS = 45;

const STORE_KEY = 'twisty-sound';

/** C major pentatonic over two octaves (C4 to C6); the solved chime carries on upward from the top. */
const SCALE = [261.63, 293.66, 329.63, 392, 440, 523.25, 587.33, 659.25, 783.99, 880, 1046.5];

/** Note for a turn this far through a solution (0 = first turn, 1 = last). */
export function noteFor(progress: number): number {
  return SCALE[Math.round(Math.max(0, Math.min(1, progress)) * (SCALE.length - 1))];
}

export interface SoundSettings {
  muted: boolean;
  /** 0..1 */
  volume: number;
}

export function parseSettings(text: string | null): SoundSettings {
  const settings: SoundSettings = { muted: false, volume: 0.6 };
  try {
    const v = JSON.parse(text ?? 'null') as Partial<SoundSettings> | null;
    if (typeof v?.muted === 'boolean') settings.muted = v.muted;
    if (typeof v?.volume === 'number' && Number.isFinite(v.volume)) settings.volume = Math.max(0, Math.min(1, v.volume));
  } catch {
    // unreadable settings: keep the defaults
  }
  return settings;
}

/** Decides which turns get a click. Turns closer together than the gap share one, played softer. */
export class ClickLimiter {
  private last = -Infinity;
  private skipped = 0;

  /** Loudness (0..1) for a turn at time `now` (ms), or 0 to stay silent. */
  next(now: number): number {
    if (now - this.last < MIN_CLICK_GAP_MS) {
      this.skipped++;
      return 0;
    }
    const dense = this.skipped > 0 || now - this.last < MIN_CLICK_GAP_MS * 2;
    this.last = now;
    this.skipped = 0;
    return dense ? 0.55 : 1;
  }
}

export class Sound {
  private ctx: AudioContext | null = null;
  private out: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private readonly clicks = new ClickLimiter();
  private settings: SoundSettings;

  constructor() {
    this.settings = parseSettings(read());
    // Browsers only allow audio after the person has clicked or pressed something.
    const unlock = () => this.context();
    window.addEventListener('pointerdown', unlock, true);
    window.addEventListener('keydown', unlock, true);
  }

  get muted(): boolean {
    return this.settings.muted;
  }
  get volume(): number {
    return this.settings.volume;
  }
  set(change: Partial<SoundSettings>): void {
    this.settings = { ...this.settings, ...change };
    if (this.out) this.out.gain.value = this.settings.volume;
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify(this.settings));
    } catch {
      // storage blocked: the setting lasts until the page closes
    }
  }

  /** One layer turn. While a solution plays, `progress` (0..1) adds a note that rises with it. */
  turn(progress?: number): void {
    const ctx = this.ready();
    if (!ctx) return;
    const level = this.clicks.next(performance.now());
    if (!level) return;
    if (progress === undefined) this.click(ctx.currentTime, level);
    else {
      this.click(ctx.currentTime, level * 0.5);
      this.note(ctx.currentTime, noteFor(progress), 0.3 * level, 0.16);
    }
  }

  /** A quick run of clicks. */
  scramble(): void {
    const ctx = this.ready();
    if (!ctx) return;
    for (let i = 0; i < 7; i++) this.click(ctx.currentTime + i * 0.05 + Math.random() * 0.015, 0.7);
  }

  /** Rising four-note chime. */
  solved(): void {
    const ctx = this.ready();
    if (!ctx) return;
    [1046.5, 1318.51, 1567.98, 2093].forEach((freq, i) => this.note(ctx.currentTime + 0.1 + i * 0.09, freq, 0.25, 0.5));
  }

  private note(t: number, freq: number, peak: number, length: number): void {
    const osc = this.ctx!.createOscillator();
    osc.type = 'triangle';
    osc.frequency.value = freq;
    osc.connect(this.envelope(t, peak, length));
    osc.start(t);
    osc.stop(t + length + 0.05);
  }

  /** A plastic "clack": a burst of filtered noise. Pitch varies a little so repeats don't drone. */
  private click(t: number, level: number): void {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.playbackRate.value = 0.85 + Math.random() * 0.3;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 2100;
    filter.Q.value = 1.4;
    src.connect(filter).connect(this.envelope(t, 0.9 * level, 0.045));
    src.start(t);
    src.stop(t + 0.06);
  }

  private envelope(t: number, peak: number, length: number): GainNode {
    const gain = this.ctx!.createGain();
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(peak, t + 0.003);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + length);
    gain.connect(this.out!);
    return gain;
  }

  /** The audio context when a sound can actually be heard now, else null. */
  private ready(): AudioContext | null {
    if (this.settings.muted || this.settings.volume === 0) return null;
    // A suspended context would save sounds up and play them all at once later.
    return this.ctx?.state === 'running' ? this.ctx : null;
  }

  private context(): void {
    if (!this.ctx) {
      if (typeof AudioContext === 'undefined') return;
      this.ctx = new AudioContext();
      this.out = this.ctx.createGain();
      this.out.gain.value = this.settings.volume;
      this.out.connect(this.ctx.destination);
      this.noise = this.ctx.createBuffer(1, Math.ceil(this.ctx.sampleRate * 0.1), this.ctx.sampleRate);
      const data = this.noise.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
  }
}

function read(): string | null {
  try {
    return localStorage.getItem(STORE_KEY);
  } catch {
    return null;
  }
}
