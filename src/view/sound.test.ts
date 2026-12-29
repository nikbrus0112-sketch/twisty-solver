import { describe, expect, it } from 'vitest';
import { ClickLimiter, MIN_CLICK_GAP_MS, noteFor, parseSettings } from './sound';

describe('click limiter', () => {
  it('clicks every turn at hand speed', () => {
    const c = new ClickLimiter();
    expect([0, 300, 600].map((t) => c.next(t))).toEqual([1, 1, 1]);
  });

  it('thins and softens very fast playback', () => {
    const c = new ClickLimiter();
    const levels = Array.from({ length: 5000 }, (_, i) => c.next(i * 0.2)); // 5000 turns in 1 s
    const heard = levels.filter((v) => v > 0);
    expect(heard.length).toBeLessThanOrEqual(1000 / MIN_CLICK_GAP_MS + 1);
    expect(heard.length).toBeGreaterThan(15);
    expect(heard.slice(1).every((v) => v < 1)).toBe(true);
  });
});

describe('solve notes', () => {
  it('climbs from the first turn to the last and never goes back down', () => {
    for (const total of [2, 20, 93, 180000]) {
      const notes = Array.from({ length: total }, (_, i) => noteFor(i / (total - 1)));
      expect(notes[0]).toBe(noteFor(0));
      expect(notes[total - 1]).toBe(noteFor(1));
      expect(notes.every((n, i) => i === 0 || n >= notes[i - 1])).toBe(true);
    }
    expect(noteFor(1)).toBeGreaterThan(noteFor(0));
  });
});

describe('sound settings', () => {
  it('reads saved values and ignores junk', () => {
    expect(parseSettings('{"muted":true,"volume":0.2}')).toEqual({ muted: true, volume: 0.2 });
    expect(parseSettings('{"volume":7}')).toEqual({ muted: false, volume: 1 });
    expect(parseSettings('not json')).toEqual({ muted: false, volume: 0.6 });
    expect(parseSettings(null)).toEqual({ muted: false, volume: 0.6 });
  });
});
