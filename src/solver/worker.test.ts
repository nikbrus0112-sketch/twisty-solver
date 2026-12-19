import { describe, expect, it } from 'vitest';
import { applyMoves, isSolved, makeRng, makeShape, scramble, solvedState } from '../engine';
import { SolverClient, type WorkerLike } from './client';
import { handleMessage, type WorkerReply, type WorkerRequest } from './worker';

/** Runs the worker handler in-process, asynchronously, like a real worker would. */
function fakeWorker(log: string[]): WorkerLike {
  const w: WorkerLike = {
    onmessage: null,
    postMessage(req: WorkerRequest) {
      log.push(`post:${req.type}`);
      setTimeout(() => {
        if (dead) return;
        handleMessage(req, (r) => !dead && w.onmessage?.({ data: r }));
      }, 5);
    },
    terminate() {
      dead = true;
      log.push('terminate');
    },
  };
  let dead = false;
  return w;
}

describe('worker message handler', () => {
  it('returns a solution for each mode it supports', () => {
    const p = makeShape('cube-3');
    const s = applyMoves(p, solvedState(p), scramble(p, makeRng(4)));
    const replies: WorkerReply[] = [];
    handleMessage({ type: 'solve', id: 1, spec: 'cube-3', state: Array.from(s), mode: 'fewest' }, (r) => replies.push(r));
    const done = replies.find((r) => r.type === 'done');
    expect(done && done.type === 'done' && isSolved(p, applyMoves(p, s, done.result.moves))).toBe(true);
    if (done?.type === 'done') expect(done.result.stages[0].label).toBeTruthy();
  });

  it('reports errors and cancellation', () => {
    const replies: WorkerReply[] = [];
    handleMessage({ type: 'solve', id: 2, spec: 'nope', state: [], mode: 'fewest' }, (r) => replies.push(r));
    expect(replies[0]).toMatchObject({ type: 'error', id: 2 });
    const ac = new AbortController();
    ac.abort();
    const p = makeShape('cube-3');
    const s = applyMoves(p, solvedState(p), scramble(p, makeRng(5)));
    handleMessage({ type: 'solve', id: 3, spec: 'cube-3', state: Array.from(s), mode: 'fewest' }, (r) => replies.push(r), ac.signal);
    expect(replies[1]).toMatchObject({ type: 'error', id: 3, aborted: true });
  });
});

describe('SolverClient', () => {
  it('solves through the worker', async () => {
    const log: string[] = [];
    const client = new SolverClient(() => fakeWorker(log));
    const p = makeShape('skewb');
    const s = applyMoves(p, solvedState(p), scramble(p, makeRng(9)));
    const r = await client.solve('skewb', s, 'fewest').promise;
    expect(isSolved(p, applyMoves(p, s, r.moves))).toBe(true);
    expect(r.optimal).toBe(true);
  });

  it('cancel rejects the job and stops the worker; the next solve starts a new one', async () => {
    const log: string[] = [];
    let made = 0;
    const client = new SolverClient(() => (made++, fakeWorker(log)));
    const p = makeShape('cube-2');
    const s = applyMoves(p, solvedState(p), scramble(p, makeRng(2)));
    const job = client.solve('cube-2', s, 'fewest');
    job.cancel();
    await expect(job.promise).rejects.toMatchObject({ name: 'AbortError' });
    expect(log).toContain('terminate');
    const r = await client.solve('cube-2', s, 'fewest').promise;
    expect(isSolved(p, applyMoves(p, s, r.moves))).toBe(true);
    expect(made).toBe(2);
  });

  it('a new solve cancels the previous one', async () => {
    const client = new SolverClient(() => fakeWorker([]));
    const p = makeShape('pyraminx');
    const s = applyMoves(p, solvedState(p), scramble(p, makeRng(3)));
    const first = client.solve('pyraminx', s, 'fewest');
    const second = client.solve('pyraminx', s, 'fewest');
    await expect(first.promise).rejects.toMatchObject({ name: 'AbortError' });
    expect((await second.promise).moves.length).toBeGreaterThan(0);
  });
});
