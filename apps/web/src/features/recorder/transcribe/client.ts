import type { ModelId, StoreProblem } from './store';
import type { FromWorker, Problem, ToWorker } from './worker';

export class SpeechError extends Error {
  readonly problem: Problem;
  constructor(problem: Problem, message: string = problem) {
    super(message);
    this.name = 'SpeechError';
    this.problem = problem;
  }
}
export type { Problem, StoreProblem };

/** One worker, one question at a time. Closing it stops whatever it was doing and frees its memory. */
export class SpeechWorker {
  private readonly worker: Worker;
  private waiting: { resolve: (value: boolean | string | undefined) => void; reject: (error: Error) => void; onProgress?: (done: number, total: number) => void } | undefined;

  constructor() {
    this.worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module', name: 'speech' });
    this.worker.onmessage = ({ data }: MessageEvent<FromWorker>) => {
      const w = this.waiting;
      if (!w || !data?.type) return;
      if (data.type === 'progress') return w.onProgress?.(data.done, data.total);
      this.waiting = undefined;
      if (data.type === 'done') w.resolve(data.value);
      else w.reject(new SpeechError(data.problem, data.message));
    };
    // Out of memory ends up here on some browsers.
    this.worker.onerror = (e) => {
      e.preventDefault();
      this.fail(new SpeechError('failed', e.message || 'The worker stopped'));
    };
  }

  private fail(error: Error) {
    this.waiting?.reject(error);
    this.waiting = undefined;
  }

  private ask(message: ToWorker, onProgress?: (done: number, total: number) => void, transfer: Transferable[] = []): Promise<boolean | string | undefined> {
    return new Promise((resolve, reject) => {
      this.waiting = { resolve, reject, ...(onProgress ? { onProgress } : {}) };
      this.worker.postMessage(message, transfer);
    });
  }

  has = (model: ModelId) => this.ask({ type: 'has', model }).then(Boolean);
  download = (model: ModelId, onProgress: (done: number, total: number) => void) => this.ask({ type: 'download', model }, onProgress);
  remove = (model: ModelId) => this.ask({ type: 'remove', model });
  load = (model: ModelId) => this.ask({ type: 'load', model });
  hear = (samples: Float32Array<ArrayBuffer>, language: string) => this.ask({ type: 'hear', samples, language }, undefined, [samples.buffer]).then((t) => String(t ?? ''));

  close() {
    this.worker.terminate();
    this.fail(new SpeechError('failed', 'Stopped'));
  }
}
