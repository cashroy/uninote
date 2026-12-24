import type { Database, Recording } from '@uninote/core';
import { announceText, CHUNK, dropText, readMeta, TEXT_VERSION, type TextMeta, writeChunk } from '../search/text/store';
import { hasWords, linesOf, pagesOf } from './transcript';

/** Changes whenever the words do, and not when something else about the recording does. */
export function stampOf(recording: Recording): string {
  const fixes = Object.entries(recording).filter(([k, v]) => /^e\d+$/.test(k) && v).sort(([a], [b]) => (a < b ? -1 : 1));
  let sum = 5381;
  for (const c of JSON.stringify(fixes)) sum = (sum * 33 + c.charCodeAt(0)) >>> 0;
  return `${recording.transcriptId}/${sum}`;
}

/** Puts the words of every recording where search, Ask and Make look for them, and takes away what is gone. */
export async function publishAll(db: Database): Promise<void> {
  for (const recording of await db.recordings.list({ deleted: 'include' })) {
    const meta = await readMeta(db, recording.id);
    if (recording.deletedAt || !hasWords(recording)) {
      if (!meta) continue;
      await dropText(db, recording.id);
    } else {
      const stamp = stampOf(recording);
      if (meta?.stamp === stamp) continue;
      const pages = pagesOf(linesOf(recording));
      const next: TextMeta = { state: 'done', unit: 'time', total: pages.length, done: pages.length, version: TEXT_VERSION, attempts: 0, stamp };
      if (meta) await dropText(db, recording.id);
      for (let n = 0; n * CHUNK < Math.max(1, pages.length); n++) await writeChunk(db, recording.id, n, pages.slice(n * CHUNK, (n + 1) * CHUNK), next);
    }
    announceText(recording.id);
  }
}

/** Keeps that up to date while the app is open. */
export function keepPublished(db: Database): void {
  let work = Promise.resolve();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const soon = (wait: number) => {
    clearTimeout(timer);
    timer = setTimeout(() => (work = work.then(() => publishAll(db)).catch(console.warn)), wait);
  };
  db.onChange((tables) => tables.has('recordings') && soon(400));
  soon(1500);
}
