import list from './models.json';

/**
 * Where the speech models are kept: in this browser's own cache, in the pieces they came in. They are served from
 * UniNote's own address, only after the student agrees, and every piece is checked before it is kept. Pieces that are
 * already here are not fetched again, so a download that stops carries on from there.
 */
export type ModelId = keyof typeof list.models;
export interface ModelFile {
  name: string;
  size: number;
  hashes: string[];
}
export interface Model {
  name: string;
  folder: string;
  files: ModelFile[];
}
export const MODELS = list.models as Record<ModelId, Model>;
/** The program that runs the models. It is part of the app, and is kept with them so that it works offline. */
export const RUNTIME_SIZE = 14_848_852;
export const sizeOf = (id: ModelId) => RUNTIME_SIZE + MODELS[id].files.reduce((n, f) => n + f.size, 0);

const CACHE = 'uninote-speech';
// Only a name. The desktop app's own address cannot be used for this, and nothing is ever fetched from here.
const keyOf = (path: string) => `https://speech.uninote.invalid/${path}`;

export type StoreProblem = 'offline' | 'not-offered' | 'damaged' | 'full';
export class StoreError extends Error {
  readonly problem: StoreProblem;
  constructor(problem: StoreProblem, message: string = problem) {
    super(message);
    this.name = 'StoreError';
    this.problem = problem;
  }
}

export interface StoreOptions {
  /** `/app/` */
  base: string;
  /** The address of the runtime, which changes with each version of the app. */
  runtime: string;
  fetch?: typeof fetch;
  caches?: CacheStorage;
  signal?: AbortSignal;
}

const hex = async (bytes: ArrayBuffer) => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), (b) => b.toString(16).padStart(2, '0')).join('');
const runtimeName = (address: string) => `runtime/${address.split('/').at(-1)}`;

export class ModelStore {
  private readonly o: Required<Pick<StoreOptions, 'base' | 'runtime' | 'fetch' | 'caches'>> & { signal?: AbortSignal };
  private readonly models: Record<string, Model>;
  constructor(options: StoreOptions, models: Record<string, Model> = MODELS) {
    this.o = { fetch: (...args) => fetch(...args), caches: globalThis.caches, ...options };
    this.models = models;
  }

  private pieces(id: string) {
    const { folder, files } = this.models[id]!;
    return files.flatMap((f) => f.hashes.map((hash, n) => ({
      path: `${folder}/${f.name}.${n}`, hash, size: n < f.hashes.length - 1 ? list.piece : f.size - (f.hashes.length - 1) * list.piece,
    })));
  }

  /** Brings a model here, with the runtime. Safe to call when it is here already. */
  async download(id: string, onProgress: (done: number, total: number) => void = () => undefined): Promise<void> {
    const cache = await this.o.caches.open(CACHE);
    const wanted = this.pieces(id);
    const total = RUNTIME_SIZE + wanted.reduce((n, p) => n + p.size, 0);
    let done = 0;
    for (const { path, hash, size } of wanted) {
      if (!(await cache.match(keyOf(path)))) {
        const bytes = await this.get(`${this.o.base}models/${path}`, size, (got) => onProgress(done + got, total));
        // An app that was published without the models answers with its own front page.
        if (bytes.byteLength !== size) throw new StoreError('not-offered', `${path} has the wrong size`);
        if ((await hex(bytes)) !== hash) throw new StoreError('damaged', `${path} does not match its fingerprint`);
        await this.keep(cache, path, bytes);
      }
      done += size;
      onProgress(done, total);
    }
    await this.fetchRuntime(cache, (got) => onProgress(Math.min(total, done + got), total));
    onProgress(total, total);
  }

  private async fetchRuntime(cache: Cache, onProgress: (got: number) => void) {
    const path = runtimeName(this.o.runtime);
    if (await cache.match(keyOf(path))) return;
    const bytes = await this.get(this.o.runtime, RUNTIME_SIZE, onProgress);
    await this.keep(cache, path, bytes);
    for (const old of await cache.keys()) if (old.url.startsWith(keyOf('runtime/')) && old.url !== keyOf(path)) await cache.delete(old);
  }

  private async keep(cache: Cache, path: string, bytes: ArrayBuffer) {
    try {
      await cache.put(keyOf(path), new Response(bytes));
    } catch (error) {
      throw new StoreError('full', String((error as Error)?.message));
    }
  }

  private async get(address: string, size: number, onProgress: (got: number) => void): Promise<ArrayBuffer> {
    const { signal } = this.o;
    let answer: Response;
    try {
      answer = await this.o.fetch(address, { credentials: 'omit', ...(signal ? { signal } : {}) });
    } catch (error) {
      if (signal?.aborted) throw error;
      throw new StoreError('offline');
    }
    if (!answer.ok || answer.headers.get('Content-Type')?.startsWith('text/html')) throw new StoreError('not-offered', `${answer.status}`);
    if (!answer.body) return answer.arrayBuffer();
    const parts: Uint8Array<ArrayBuffer>[] = [];
    let got = 0;
    const reader = answer.body.getReader();
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        parts.push(value as Uint8Array<ArrayBuffer>);
        got += value.byteLength;
        if (got > size * 1.5) throw new StoreError('not-offered', 'far larger than expected');
        onProgress(Math.min(got, size));
      }
    } catch (error) {
      if (error instanceof StoreError || signal?.aborted) throw error;
      throw new StoreError('offline');
    }
    return new Blob(parts).arrayBuffer();
  }

  /** Whether all of a model is here. Browsers can clear their caches. */
  async has(id: string): Promise<boolean> {
    if (!(await this.o.caches.has(CACHE))) return false;
    const cache = await this.o.caches.open(CACHE);
    const here = new Set((await cache.keys()).map((r) => r.url));
    return this.pieces(id).every((p) => here.has(keyOf(p.path)));
  }

  /** One file of a model, put back together. Undefined when some of it is missing. */
  async read(id: string, name: string): Promise<Uint8Array<ArrayBuffer> | undefined> {
    const cache = await this.o.caches.open(CACHE);
    const file = this.models[id]!.files.find((f) => f.name === name)!;
    const bytes = new Uint8Array(file.size);
    let at = 0;
    for (const { path } of this.pieces(id).filter((p) => p.path.startsWith(`${this.models[id]!.folder}/${name}.`))) {
      const part = await (await cache.match(keyOf(path)))?.arrayBuffer();
      if (!part) return undefined;
      bytes.set(new Uint8Array(part), at);
      at += part.byteLength;
    }
    return at === file.size ? bytes : undefined;
  }

  /** The runtime for this version of the app, fetched again after an update. */
  async readRuntime(): Promise<ArrayBuffer> {
    const cache = await this.o.caches.open(CACHE);
    await this.fetchRuntime(cache, () => undefined);
    return (await cache.match(keyOf(runtimeName(this.o.runtime))))!.arrayBuffer();
  }

  /** Takes a model away, and the runtime with the last one. */
  async remove(id: string): Promise<void> {
    const cache = await this.o.caches.open(CACHE);
    for (const { path } of this.pieces(id)) await cache.delete(keyOf(path));
    const others = await Promise.all(Object.keys(this.models).filter((o) => o !== id).map((o) => this.has(o)));
    if (!others.some(Boolean)) await this.o.caches.delete(CACHE);
  }
}
