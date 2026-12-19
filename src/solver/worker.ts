/**
 * Solver Web Worker. The message handling lives in `handleMessage` so it can be tested in
 * Node; at the bottom the module wires itself to `self` when it runs inside a worker.
 */
import { makeShape } from '../engine';
import { getSolver } from './index';
import { warmTwoPhase } from './fewest/twophase';
import type { SolveMode, SolveResult } from './types';

export type WorkerRequest =
  | { type: 'solve'; id: number; spec: string; state: number[]; mode: SolveMode }
  /** Build a shape's tables ahead of time (solves the solved state, which is instant after). */
  | { type: 'warm'; id: number; spec: string; mode: SolveMode };

export type WorkerReply =
  | { type: 'progress'; id: number; fraction: number; note?: string }
  | { type: 'done'; id: number; result: SolveResult }
  | { type: 'error'; id: number; message: string; aborted?: boolean };

/** Run one request. `signal` lets in-process callers cancel; a real worker is terminated instead. */
export function handleMessage(req: WorkerRequest, post: (r: WorkerReply) => void, signal?: AbortSignal): void {
  try {
    const puzzle = makeShape(req.spec);
    const state =
      req.type === 'solve' ? Uint16Array.from(req.state) : Uint16Array.from(puzzle.stickers, (_, i) => i);
    const result = getSolver(req.mode)(puzzle, state, {
      signal,
      onProgress: (fraction, note) => post({ type: 'progress', id: req.id, fraction, note }),
    });
    post({ type: 'done', id: req.id, result });
  } catch (e) {
    const err = e as Error;
    post({ type: 'error', id: req.id, message: err.message, aborted: err.name === 'AbortError' });
  }
}

declare const WorkerGlobalScope: { new (): unknown } | undefined;
if (typeof WorkerGlobalScope !== 'undefined' && self instanceof (WorkerGlobalScope as never)) {
  const scope = self as unknown as DedicatedWorkerGlobalScope;
  scope.onmessage = (ev: MessageEvent<WorkerRequest>) => handleMessage(ev.data, (r) => scope.postMessage(r));
  // Build the 3×3 two-phase tables (~0.4 s, used by every cube from 3×3 up) while the user is still scrambling.
  setTimeout(() => warmTwoPhase(), 0);
}
