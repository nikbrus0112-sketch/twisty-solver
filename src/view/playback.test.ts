import { describe, expect, it } from 'vitest';
import { type Move, type State, applyMove, applyMoves, makeRng, makeShape, scramble, solvedState, invertMoves, isSolved } from '../engine';
import { Playback, type PlaybackDriver } from './playback';

/** Fake view: keeps its own state, animations finish on the next microtask. */
function fakeDriver(p: ReturnType<typeof makeShape>, start: State) {
  const d = {
    shown: start,
    animations: 0,
    speed: 1,
    stopped: 0,
    async animate(m: Move) {
      d.animations++;
      await Promise.resolve();
      d.shown = applyMove(p, d.shown, m);
      return true;
    },
    stop() {
      d.stopped++;
    },
    show(s: State) {
      d.shown = s;
    },
    setSpeed(s: number) {
      d.speed = s;
    },
  } satisfies PlaybackDriver & Record<string, unknown>;
  return d;
}

function setup() {
  const p = makeShape('cube-3');
  const scr = scramble(p, makeRng(3), 20);
  const start = applyMoves(p, solvedState(p), scr);
  const sol = invertMoves(p, scr);
  const d = fakeDriver(p, start);
  const pb = new Playback(p, start, sol, [{ label: 'All', start: 0, end: sol.length }], d);
  return { p, start, sol, d, pb };
}

const same = (a: State, b: State) => [...a].join() === [...b].join();

describe('Playback', () => {
  it('plays to the end and the view ends solved', async () => {
    const { p, d, pb, sol } = setup();
    await pb.play();
    expect(pb.index).toBe(sol.length);
    expect(pb.done).toBe(true);
    expect(isSolved(p, d.shown)).toBe(true);
    expect(d.animations).toBe(sol.length);
  });
  it('stepping forward and back keeps view == start + moves[0..i]', async () => {
    const { p, d, pb, start, sol } = setup();
    for (let k = 0; k < 5; k++) await pb.stepForward();
    expect(pb.index).toBe(5);
    expect(same(d.shown, applyMoves(p, start, sol.slice(0, 5)))).toBe(true);
    for (let k = 0; k < 3; k++) await pb.stepBack();
    expect(pb.index).toBe(2);
    expect(same(d.shown, applyMoves(p, start, sol.slice(0, 2)))).toBe(true);
    await pb.stepBack();
    await pb.stepBack();
    await pb.stepBack(); // already at 0: no-op
    expect(pb.index).toBe(0);
    expect(same(d.shown, start)).toBe(true);
  });
  it('seek jumps without animating', () => {
    const { p, d, pb, start, sol } = setup();
    pb.seek(12);
    expect(d.animations).toBe(0);
    expect(same(d.shown, applyMoves(p, start, sol.slice(0, 12)))).toBe(true);
    pb.seek(999);
    expect(pb.index).toBe(sol.length);
    expect(isSolved(p, d.shown)).toBe(true);
  });
  it('pause stops mid-way and resume finishes', async () => {
    const { p, d, pb, start, sol } = setup();
    const run = pb.play();
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    pb.pause();
    await run;
    expect(pb.playing).toBe(false);
    const i = pb.index;
    expect(i).toBeLessThan(sol.length);
    expect(same(d.shown, applyMoves(p, start, sol.slice(0, i)))).toBe(true);
    await pb.play();
    expect(isSolved(p, d.shown)).toBe(true);
  });
  it('instant speed jumps to the end', async () => {
    const { p, d, pb } = setup();
    pb.setSpeed(Infinity);
    expect(d.speed).toBe(Infinity);
    await pb.play();
    expect(d.animations).toBe(0);
    expect(isSolved(p, d.shown)).toBe(true);
  });
  it('play when done restarts from the beginning', async () => {
    const { pb, d, sol } = setup();
    pb.seek(sol.length);
    await pb.play();
    expect(d.animations).toBe(sol.length);
  });
  it('quick repeated steps add up instead of cancelling', async () => {
    const { p, d, pb, start, sol } = setup();
    const a = pb.stepForward();
    pb.stepForward();
    pb.stepForward();
    pb.stepForward();
    await pb.stepForward();
    await a;
    expect(pb.index).toBe(5);
    expect(same(d.shown, applyMoves(p, start, sol.slice(0, 5)))).toBe(true);
    pb.stepBack();
    pb.stepBack();
    await pb.stepBack();
    expect(pb.index).toBe(2);
    expect(same(d.shown, applyMoves(p, start, sol.slice(0, 2)))).toBe(true);
  });
  it('high speeds queue several moves at once and still end solved', async () => {
    const { p, d, pb, sol } = setup();
    pb.setSpeed(20);
    await pb.play();
    expect(pb.index).toBe(sol.length);
    expect(isSolved(p, d.shown)).toBe(true);
  });
  it('reports the current stage', () => {
    const p = makeShape('cube-3');
    const moves = [0, 1, 2, 3].map((g) => ({ grip: g, amount: 1 }));
    const d = fakeDriver(p, solvedState(p));
    const pb = new Playback(p, solvedState(p), moves, [
      { label: 'A', start: 0, end: 2 },
      { label: 'B', start: 2, end: 4 },
    ], d);
    expect(pb.currentStage?.label).toBe('A');
    pb.seek(2);
    expect(pb.currentStage?.label).toBe('B');
    pb.seek(4);
    expect(pb.currentStage?.label).toBe('B');
  });
});
