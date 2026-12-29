// Sound effects, synthesized with Web Audio (no audio files). A turn is a low, soft "thock". While a
// solution plays each turn is also a mallet note, one step up a pentatonic ladder as the solve gets
// closer, ringing into a small room; becoming solved resolves the climb into a strummed major chord.

/** Fastest click rate. Playback can commit thousands of turns a second; more than this is just noise. */
export const MIN_CLICK_GAP_MS = 60;

const STORE_KEY = 'twisty-sound';

/** Master level at full volume; the compressor after it catches peaks. */
const GAIN = 1.5;

/**
 * C major pentatonic from G3 to C7. Any notes of it sound good ringing together, and with this many
 * rungs a 20-move solve climbs on nearly every move.
 */
const LADDER = [196, 220, 261.63, 293.66, 329.63, 392, 440, 523.25, 587.33, 659.25, 783.99, 880, 1046.5, 1174.66, 1318.51, 1567.98, 1760, 2093];

/** The chord the climb resolves to: C major, rolled from the bass up to the top of the ladder. */
const FINALE = [130.81, 261.63, 392, 523.25, 659.25, 783.99, 1046.5, 1318.51, 2093];

/** Note for a turn this far through a solution (0 = first turn, 1 = last). */
export function noteFor(progress: number): number {
  return LADDER[Math.round(Math.max(0, Math.min(1, progress)) * (LADDER.length - 1))];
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
  private room: ConvolverNode | null = null;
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
    if (this.out) this.out.gain.value = this.settings.volume * GAIN;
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
    const t = ctx.currentTime;
    if (progress === undefined) this.thock(t, level);
    else {
      this.thock(t, level * 0.45);
      const p = Math.max(0, Math.min(1, progress));
      // Slightly louder and brighter toward the end, so the climb builds; shorter when turns pile up.
      this.mallet(t, noteFor(p), level * (0.2 + 0.1 * p), level < 1 ? 0.25 : 0.55, p);
    }
  }

  /** A quick, uneven run of turns. */
  scramble(): void {
    const ctx = this.ready();
    if (!ctx) return;
    for (let i = 0; i < 6; i++) this.thock(ctx.currentTime + i * 0.065 + Math.random() * 0.02, 0.5 + Math.random() * 0.3);
  }

  /** The payoff: the chord rolls upward and rings out. */
  solved(): void {
    const ctx = this.ready();
    if (!ctx) return;
    FINALE.forEach((freq, i) => this.mallet(ctx.currentTime + 0.14 + i * 0.038, freq, i === 0 ? 0.22 : 0.13, i === 0 ? 1.8 : 1.5, 0.7));
  }

  /** A struck wooden bar: the note, plus a high partial (two octaves up) that dies away fast. */
  private mallet(t: number, freq: number, peak: number, length: number, bright: number): void {
    this.tone(t, freq, peak, length);
    this.tone(t, freq * 4, peak * (0.08 + 0.14 * bright), length * 0.18);
    this.tone(t, freq * 2, peak * 0.12, length * 0.5);
  }

  private tone(t: number, freq: number, peak: number, length: number): void {
    if (freq > 9000) return;
    const osc = this.ctx!.createOscillator();
    osc.frequency.value = freq;
    osc.connect(this.envelope(t, peak, length));
    osc.start(t);
    osc.stop(t + length + 0.05);
  }

  /** A turn snapping home: a low knock under a muffled rustle of plastic. Varied so repeats don't drone. */
  private thock(t: number, level: number): void {
    const ctx = this.ctx!;
    const vary = 0.9 + Math.random() * 0.2;
    const knock = ctx.createOscillator();
    knock.frequency.setValueAtTime(210 * vary, t);
    knock.frequency.exponentialRampToValueAtTime(110 * vary, t + 0.05);
    knock.connect(this.envelope(t, 0.45 * level, 0.07));
    knock.start(t);
    knock.stop(t + 0.1);
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.playbackRate.value = vary;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 1500 * vary;
    src.connect(filter).connect(this.envelope(t, 0.3 * level, 0.035));
    src.start(t);
    src.stop(t + 0.05);
  }

  private envelope(t: number, peak: number, length: number): GainNode {
    const gain = this.ctx!.createGain();
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(peak, t + 0.005);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + length);
    gain.connect(this.out!);
    gain.connect(this.room!);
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
      this.out.gain.value = this.settings.volume * GAIN;
      // Keeps the chord and fast playback from clipping.
      const limit = this.ctx.createDynamicsCompressor();
      limit.threshold.value = -10;
      limit.ratio.value = 6;
      this.out.connect(limit).connect(this.ctx.destination);
      this.room = this.ctx.createConvolver();
      this.room.buffer = roomImpulse(this.ctx);
      const wet = this.ctx.createGain();
      wet.gain.value = 0.35;
      this.room.connect(wet).connect(this.out);
      this.noise = this.ctx.createBuffer(1, Math.ceil(this.ctx.sampleRate * 0.1), this.ctx.sampleRate);
      const data = this.noise.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
  }
}

/** A short, fading stereo noise tail: the echo of a small room. */
function roomImpulse(ctx: AudioContext): AudioBuffer {
  const length = Math.ceil(ctx.sampleRate * 1.1);
  const buffer = ctx.createBuffer(2, length, ctx.sampleRate);
  for (let c = 0; c < 2; c++) {
    const data = buffer.getChannelData(c);
    for (let i = 0; i < length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / length) ** 3;
  }
  return buffer;
}

function read(): string | null {
  try {
    return localStorage.getItem(STORE_KEY);
  } catch {
    return null;
  }
}
