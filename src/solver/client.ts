/**
 * Main-thread API for solving off the UI thread:
 *
 *   const solver = new SolverClient();
 *   const job = solver.solve('cube-3', state, 'fewest', (f) => bar.value = f);
 *   const result = await job.promise;   // or job.cancel()
 *
 * One solve runs at a time; starting a new one cancels the previous. Cancelling terminates
 * the worker (a synchronous solve can't be interrupted otherwise) and a fresh one is started
 * on the next request, so its tables are rebuilt then.
 */
import type { State } from '../engine';
import type { SolveMode, SolveResult } from './types';
import type { WorkerReply, WorkerRequest } from './worker';

/** The part of `Worker` the client uses (lets tests pass a fake). */
export interface WorkerLike {
  postMessage(msg: WorkerRequest): void;
  terminate(): void;
  onmessage: ((ev: { data: WorkerReply }) => void) | null;
}

export interface SolveJob {
  promise: Promise<SolveResult>;
  cancel(): void;
}

export class SolveCancelled extends Error {
  constructor() {
    super('Solve cancelled');
    this.name = 'AbortError';
  }
}

const defaultFactory = (): WorkerLike =>
  new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' }) as unknown as WorkerLike;

interface Pending {
  resolve(r: SolveResult): void;
  reject(e: Error): void;
  onProgress?: (fraction: number, note?: string) => void;
}

export class SolverClient {
  private worker: WorkerLike | null = null;
  private nextId = 1;
  private pending = new Map<number, Pending>();
  private current: SolveJob | null = null;

  constructor(private factory: () => WorkerLike = defaultFactory) {}

  private ensure(): WorkerLike {
    if (!this.worker) {
      const w = this.factory();
      w.onmessage = (ev) => this.receive(ev.data);
      this.worker = w;
    }
    return this.worker;
  }

  private receive(r: WorkerReply) {
    const p = this.pending.get(r.id);
    if (!p) return;
    if (r.type === 'progress') return p.onProgress?.(r.fraction, r.note);
    this.pending.delete(r.id);
    if (r.type === 'done') p.resolve(r.result);
    else p.reject(r.aborted ? new SolveCancelled() : new Error(r.message));
  }

  private send(req: WorkerRequest, pend: Pending) {
    this.pending.set(req.id, pend);
    this.ensure().postMessage(req);
  }

  /** Solve `state` of shape `spec` in the worker. */
  solve(
    spec: string,
    state: State,
    mode: SolveMode,
    onProgress?: (fraction: number, note?: string) => void,
  ): SolveJob {
    this.current?.cancel();
    const id = this.nextId++;
    let settled = false;
    const promise = new Promise<SolveResult>((resolve, reject) => {
      this.send(
        { type: 'solve', id, spec, state: Array.from(state), mode },
        {
          resolve: (r) => ((settled = true), resolve(r)),
          reject: (e) => ((settled = true), reject(e)),
          onProgress,
        },
      );
    });
    const job: SolveJob = {
      promise,
      cancel: () => {
        if (settled || !this.pending.has(id)) return;
        // Every request in flight dies with the worker.
        this.terminate();
      },
    };
    promise.finally(() => {
      if (this.current === job) this.current = null;
    }).catch(() => {});
    this.current = job;
    return job;
  }

  /** Build a shape's solver tables in the background. Resolves when ready; never rejects. */
  warm(spec: string, mode: SolveMode = 'fewest'): Promise<void> {
    const id = this.nextId++;
    return new Promise<void>((resolve) => {
      this.send({ type: 'warm', id, spec, mode }, { resolve: () => resolve(), reject: () => resolve() });
    });
  }

  private terminate() {
    this.worker?.terminate();
    this.worker = null;
    const all = [...this.pending.values()];
    this.pending.clear();
    for (const p of all) p.reject(new SolveCancelled());
  }

  /** Stop the worker and reject anything in flight. */
  dispose() {
    this.terminate();
  }
}
