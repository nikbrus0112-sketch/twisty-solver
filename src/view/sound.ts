// Sound effects, synthesized with Web Audio (no audio files). A turn is a low, soft "thock". While a
// solution plays each turn is also a synth pluck, one step up a pentatonic ladder as the solve gets
// closer, its filter opening as it goes; becoming solved lands the climb on a swelling synth chord.

/** Fastest click rate. Playback can commit thousands of turns a second; more than this is just noise. */
export const MIN_CLICK_GAP_MS = 60;

const STORE_KEY = 'twisty-sound';

/** Master level at full volume; the compressor after it catches peaks. */
const GAIN = 1.5;

/**
 * C major pentatonic from G2 to C6. The notes overlap cleanly, and with this many rungs a 20-move
 * solve climbs on nearly every move.
 */
const LADDER = [98, 110, 130.81, 146.83, 164.81, 196, 220, 261.63, 293.66, 329.63, 392, 440, 523.25, 587.33, 659.25, 783.99, 880, 1046.5];

/** The chord the climb lands on: a wide C major stab. */
const FINALE = [130.81, 196, 261.63, 329.63, 392, 523.25];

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
      // The filter opens and the level lifts toward the end, so the climb builds; shorter when turns pile up.
      this.synth(t, noteFor(p), level * (0.16 + 0.08 * p), level < 1 ? 0.14 : 0.24, 700 + 4300 * p);
    }
  }

  /** A quick, uneven run of turns. */
  scramble(): void {
    const ctx = this.ready();
    if (!ctx) return;
    for (let i = 0; i < 6; i++) this.thock(ctx.currentTime + i * 0.065 + Math.random() * 0.02, 0.5 + Math.random() * 0.3);
  }

  /** The payoff: a synth chord that swells open over a falling sub bass. */
  solved(): void {
    const ctx = this.ready();
    if (!ctx) return;
    const t = ctx.currentTime + 0.14;
    for (const freq of FINALE) this.synth(t, freq, 0.07, 1.3, 6000, 0.35);
    const sub = ctx.createOscillator();
    sub.frequency.setValueAtTime(130.81, t);
    sub.frequency.exponentialRampToValueAtTime(65.41, t + 0.3);
    sub.connect(this.envelope(t, 0.4, 1.1));
    sub.start(t);
    sub.stop(t + 1.15);
  }

  /**
   * One synth voice: two detuned saws and a square an octave down, through a resonant low-pass.
   * The filter snaps from `cutoff` shut (a pluck), or with `swell` seconds, opens up to it.
   */
  private synth(t: number, freq: number, peak: number, length: number, cutoff: number, swell = 0): void {
    const ctx = this.ctx!;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.Q.value = swell ? 3 : 7;
    const closed = Math.min(cutoff, Math.max(200, freq * 1.5));
    filter.frequency.setValueAtTime(swell ? closed : cutoff, t);
    filter.frequency.exponentialRampToValueAtTime(swell ? cutoff : closed, t + (swell || length));
    filter.connect(this.envelope(t, peak, length));
    const voices: [OscillatorType, number, number][] = [
      ['sawtooth', freq, -9],
      ['sawtooth', freq, 9],
      ['square', freq / 2, 0],
    ];
    for (const [type, f, detune] of voices) {
      const osc = ctx.createOscillator();
      osc.type = type;
      osc.frequency.value = f;
      osc.detune.value = detune;
      osc.connect(filter);
      osc.start(t);
      osc.stop(t + length + 0.05);
    }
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
      wet.gain.value = 0.2;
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
