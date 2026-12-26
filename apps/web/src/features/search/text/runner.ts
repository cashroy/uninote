import type { Database, FileRecord, FileStore } from '@uninote/core';
import { formatOf, hasText } from '../../viewer/format';
import type { ExtractMessage, ExtractRequest } from './extract.worker';
import { announceText, CHUNK, readMeta, TEXT_VERSION, type TextMeta, writeChunk, writeMeta } from './store';

const GIVE_UP = 3;
/** No news from the reader for this long means the file has it stuck. */
const STUCK_MS = 60_000;
/** Fewer letters a page than this, on average, is a scan with a stray page number. */
const SCAN_LETTERS = 12;

let first: string | null = null;
let wake: (() => void) | undefined;
let started = false;

/** Read this file before the others: it was just added or opened. */
export function readSoon(fileId: string) {
  first = fileId;
  wake?.();
}

/** Reads the words out of every file in the library, one at a time, in one tab only. Carries on until the page closes. */
export function startReading(db: Database, files: FileStore): void {
  if (started) return;
  started = true;
  const settled = new Set<string>();
  let woken = false;
  let rouse: (() => void) | undefined;
  wake = () => {
    woken = true;
    rouse?.();
  };
  const run = async () => {
    for (;;) {
      woken = false;
      const next = await nextFile(db, files, settled);
      if (next) {
        try {
          await readFile(db, files, next);
        } catch (error) {
          // Most likely storage is full. Leave it for the next visit instead of trying in a loop.
          console.warn('The text of a file could not be saved.', error);
          settled.add(next.id);
        }
      } else if (!woken) {
        // Contents that sync is still fetching arrive without a sign, so look again now and then.
        await new Promise<void>((resolve) => {
          rouse = resolve;
          setTimeout(resolve, 60_000);
        });
      }
    }
  };
  db.onChange((tables) => (tables.has('items') || tables.has('files')) && wake?.());
  // For this library alone. A window with someone else's holds its own for as long as it is open.
  if (navigator.locks) void navigator.locks.request(`uninote-text:${db.idb.name}`, run);
  else void run();
}

async function nextFile(db: Database, files: FileStore, settled: Set<string>): Promise<FileRecord | undefined> {
  const [records, items] = await Promise.all([db.files.list(), db.items.list()]);
  const newest = new Map<string, number>();
  for (const i of items) if (i.fileId) newest.set(i.fileId, Math.max(newest.get(i.fileId) ?? 0, i.createdAt));
  const waiting = records
    .filter((f) => newest.has(f.id) && !settled.has(f.id) && hasText(formatOf(f)))
    .sort((a, b) => Number(b.id === first) - Number(a.id === first) || newest.get(b.id)! - newest.get(a.id)!);
  for (const file of waiting) {
    const meta = await readMeta(db, file.id);
    if (meta && meta.state !== 'waiting') settled.add(file.id);
    else if (await files.has(file.id)) return file;
  }
  return undefined;
}

async function readFile(db: Database, files: FileStore, file: FileRecord) {
  const before = await readMeta(db, file.id);
  let meta: TextMeta = before ?? { state: 'waiting', unit: 'part', total: 0, done: 0, version: TEXT_VERSION, attempts: 0 };
  const finish = async (state: TextMeta['state']) => {
    await writeMeta(db, file.id, { ...meta, state });
    announceText(file.id);
  };
  if (meta.attempts >= GIVE_UP) return finish('failed');
  meta = { ...meta, attempts: meta.attempts + 1 };
  await writeMeta(db, file.id, meta);
  const blob = await files.read(file);
  // It went away in between. Failing here leaves it for the next visit, where returning would try for ever.
  if (!blob) throw new Error('The contents are gone.');

  let letters = 0;
  let pending: string[] = [];
  let work = Promise.resolve();
  const outcome = await new Promise<'done' | 'locked' | 'failed'>((resolve, reject) => {
    const worker = new Worker(new URL('./extract.worker.ts', import.meta.url), { type: 'module' });
    let timer = 0;
    const end = (how: 'done' | 'locked' | 'failed') => {
      clearTimeout(timer);
      worker.terminate();
      work.then(() => resolve(how), reject);
    };
    const alive = () => {
      clearTimeout(timer);
      timer = window.setTimeout(() => end('failed'), STUCK_MS);
    };
    const save = (last: boolean) => {
      while (pending.length >= CHUNK || (last && pending.length)) {
        const chunk = pending.slice(0, CHUNK);
        pending = pending.slice(CHUNK);
        const n = meta.done / CHUNK;
        // Getting somewhere is not a failed attempt, however often the tab is closed.
        meta = { ...meta, done: meta.done + chunk.length, attempts: 0 };
        const now = meta;
        work = work.then(() => writeChunk(db, file.id, n, chunk, now));
      }
    };
    worker.onerror = () => end('failed');
    worker.onmessage = ({ data }: MessageEvent<ExtractMessage>) => {
      // PDF.js says hello from the same worker, which is no news about the file.
      if (!data.type) return;
      alive();
      if (data.type === 'start') {
        // Only PDFs carry on from where they stopped. The rest are quick, and start again.
        if (data.unit !== 'page' || formatOf(file) !== 'pdf') meta = { ...meta, done: 0 };
        meta = { ...meta, unit: data.unit, total: data.total };
      } else if (data.type === 'pages') {
        pending.push(...data.pages);
        for (const p of data.pages) letters += p.match(/[\p{L}\p{N}]/gu)?.length ?? 0;
        save(false);
      } else if (data.type === 'end') {
        save(true);
        end('done');
      } else if (data.type === 'error') {
        end(data.state);
      }
    };
    alive();
    worker.postMessage({ blob, format: formatOf(file), from: meta.done } satisfies ExtractRequest);
  });
  // After carrying on part way, the letters counted are only from the rest, so do not call it a scan.
  const scan = !before?.done && letters < (formatOf(file) === 'pdf' ? SCAN_LETTERS * meta.total : 1);
  await finish(outcome === 'done' ? (scan ? 'empty' : 'done') : outcome);
}
