import { openDb } from '../../data/open';
import type { Answers, FindRequest, PassagesRequest, StatusRequest } from './search.worker';

let worker: Worker | undefined;
let count = 0;
const waiting = new Map<number, { resolve: (value: never) => void; reject: (error: Error) => void }>();

function start(): Worker {
  if (worker) return worker;
  worker = new Worker(new URL('./search.worker.ts', import.meta.url), { type: 'module' });
  worker.onmessage = ({ data }: MessageEvent<{ id: number; value?: unknown; error?: string }>) => {
    const call = waiting.get(data.id);
    waiting.delete(data.id);
    if (data.error) call?.reject(new Error(data.error));
    else call?.resolve(data.value as never);
  };
  worker.onerror = (e) => {
    e.preventDefault();
    for (const call of waiting.values()) call.reject(new Error(e.message || 'Search stopped'));
    waiting.clear();
    // Start again on the next search.
    worker?.terminate();
    worker = undefined;
  };
  // Each account on a device has its own library. The worker must search the one that is open here.
  worker.postMessage({ library: openDb().idb.name });
  return worker;
}

/** Loads the index and starts keeping it up to date, so that the first search is quick. */
export const warmUp = () => void start();

export function ask<R extends FindRequest | PassagesRequest | StatusRequest>(request: R): Promise<Answers[R['type']]> {
  return new Promise((resolve, reject) => {
    const id = ++count;
    waiting.set(id, { resolve, reject });
    start().postMessage({ id, ...request });
  });
}
