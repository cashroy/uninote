import type { Database, FileStore, InkPage } from '@uninote/core';
import type { BoardStore } from './store';

/** A page is read this long after it was left. Coming back and writing more starts the wait again. */
const WAIT = 45_000;
/** The same page is not sent more often than this, however much is changed on it. */
const AGAIN = 10 * 60_000;

/**
 * Reads pages by themselves once the student has moved on from them, when they turned that on. Whatever stops one (no
 * connection, nothing left for the day, not agreed yet) stops this until the notebook is opened again: it never
 * asks, and never tries in a loop. A Claude key is never used here, because each request costs the student money.
 */
export function autoRead(db: Database, files: FileStore, store: BoardStore, pagesNow: () => readonly InkPage[]): () => void {
  const stop = new AbortController();
  const left = new Map<string, number>();
  const read = new Map<string, number>();
  let on: string | undefined;
  let busy = false;
  const tick = async () => {
    const pages = pagesNow();
    const here = pages[store.board?.current ?? 0]?.id;
    if (here !== on) {
      if (on) left.set(on, Date.now());
      on = here;
      if (here) left.delete(here);
    }
    if (busy || !navigator.onLine) return;
    const next = [...left].find(([id, at]) => Date.now() - at > WAIT && Date.now() - (read.get(id) ?? 0) > AGAIN)?.[0];
    const page = next && pages.find((p) => p.id === next);
    if (!next) return;
    left.delete(next);
    if (!page || page.reading?.edited) return;
    busy = true;
    try {
      const [{ look, readPage, worthReading }, { aiService }] = await Promise.all([import('./reading'), import('../ask/service')]);
      const { unread, strokes } = await look(db, page);
      if (!unread || !worthReading(strokes)) return;
      const ai = aiService(db, files);
      const state = await ai.look();
      const { engine, agreed } = ai.get();
      if (!state.ok || !agreed[engine] || engine === 'claude') return end();
      read.set(next, Date.now());
      await readPage(db, ai, page, stop.signal);
    } catch (error) {
      if (!stop.signal.aborted) console.warn('Reading by itself has stopped for now.', error);
      end();
    } finally {
      busy = false;
    }
  };
  const timer = setInterval(() => void tick(), 5000);
  const end = () => {
    clearInterval(timer);
    stop.abort();
  };
  return end;
}
