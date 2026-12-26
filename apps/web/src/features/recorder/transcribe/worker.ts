import runtime from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url';
import { type Engine, openEngine } from './engine';
import { type ModelId, ModelStore, StoreError, type StoreProblem } from './store';

/** Downloads models and runs them, away from the page. Stopping is done by ending the worker: nothing here has to be saved. */
export type ToWorker =
  | { type: 'download'; model: ModelId }
  | { type: 'has'; model: ModelId }
  | { type: 'remove'; model: ModelId }
  | { type: 'load'; model: ModelId }
  | { type: 'hear'; samples: Float32Array<ArrayBuffer>; language: string };
export type Problem = StoreProblem | 'missing' | 'failed';
export type FromWorker =
  | { type: 'progress'; done: number; total: number }
  | { type: 'done'; value?: boolean | string }
  | { type: 'error'; problem: Problem; message: string };

const store = new ModelStore({ base: import.meta.env.BASE_URL, runtime: new URL(runtime, location.href).href });
let engine: Engine | undefined;
const send = (message: FromWorker) => postMessage(message);

async function answer(request: ToWorker): Promise<boolean | string | undefined> {
  switch (request.type) {
    case 'has': return store.has(request.model);
    case 'remove': return store.remove(request.model).then(() => undefined);
    case 'download': {
      let last = 0;
      return store.download(request.model, (done, total) => {
        if (Date.now() - last < 100 && done < total) return;
        last = Date.now();
        send({ type: 'progress', done, total });
      }).then(() => undefined);
    }
    case 'load': {
      if (!(await store.has(request.model))) throw new Error('missing');
      engine = await openEngine(store, request.model);
      return undefined;
    }
    case 'hear': return engine!.transcribe(request.samples, request.language);
  }
}

onmessage = async ({ data }: MessageEvent<ToWorker>) => {
  try {
    const value = await answer(data);
    send({ type: 'done', ...(value === undefined ? {} : { value }) });
  } catch (error) {
    const message = String((error as Error)?.message ?? error);
    send({ type: 'error', problem: error instanceof StoreError ? error.problem : message === 'missing' ? 'missing' : 'failed', message });
  }
};
