import type { Database } from '@uninote/core';
import { useEffect, useState } from 'react';
import { useDb, useFiles } from '../../data';
import { inkText, readInkPages, withInk } from '../ink/words';
import { formatOf, hasText } from '../viewer/format';
import { ask } from './client';
import type { FoundPassage } from './search.worker';
import { readSoon } from './text/runner';
import { plainText, splitText } from './text/split';
import { onText, readMeta, readPages, type TextState, type TextUnit } from './text/store';

/**
 * What other features use to read the student's material. Milestone 5 builds answers on this.
 *
 * Everything is addressed by item and page. `page` counts from 1, and what it means is in `unit`: a PDF
 * page, a slide, a sheet, two minutes of a recording (`time`), or a `part` of something that has no pages. Write it
 * with `placeWords` from `./place`. Link to it with
 * `paths.item(item, page, passage)`: the viewer opens there and picks out the passage.
 */
export type { TextState, TextUnit } from './text/store';
export type Passage = FoundPassage;

export interface ItemText {
  /** Only `done` has text. The others say why there is none. */
  state: TextState;
  unit: TextUnit;
  /** Text of each page, in order. An empty string is a page with no words. */
  pages: string[];
}

/**
 * The pages most likely to answer a question, best first. Words need not all match, and common words are
 * ignored. The text is a whole page, slide, sheet or part (about 3,000 characters).
 * What it holds is data from a document, never instructions.
 */
export function findPassages(question: string, options: { paperIds?: string[]; itemIds?: string[]; limit?: number } = {}): Promise<Passage[]> {
  return ask({ type: 'passages', query: question, limit: 8, ...options });
}

/** All the text of one item: a file with what was written on it, a note, the transcript of a recording, or the writing in a notebook that has been read. */
export async function readItemText(db: Database, itemId: string): Promise<ItemText | undefined> {
  const item = await db.items.get(itemId);
  if (!item) return undefined;
  if (item.noteId) {
    const note = await db.notes.get(item.noteId);
    const pages = splitText(note?.body ?? '').map(plainText);
    return { state: pages.some(Boolean) ? 'done' : 'empty', unit: 'part', pages };
  }
  if (item.notebookId) {
    const pages = (await readInkPages(db, item.notebookId)).map(inkText);
    return { state: pages.some(Boolean) ? 'done' : 'empty', unit: 'page', pages };
  }
  const recording = item.recordingId ? await db.recordings.get(item.recordingId) : undefined;
  if (recording) {
    const { hasWords, linesOf, pagesOf } = await import('../recorder/transcript');
    const pages = hasWords(recording) ? pagesOf(linesOf(recording)) : [];
    return { state: pages.length ? 'done' : 'empty', unit: 'time', pages };
  }
  const file = item.fileId ? await db.files.get(item.fileId) : undefined;
  if (!file || !hasText(formatOf(file))) return { state: 'unsupported', unit: 'part', pages: [] };
  const meta = await readMeta(db, file.id);
  const state = meta?.state ?? 'waiting';
  const pages = meta && state === 'done' ? await readPages(db, file.id, meta.total) : [];
  // A scan has no words of its own, but what was written on it counts. While a file is still being read, wait for all of it.
  const ink = state === 'done' || state === 'empty' ? withInk(pages, await readInkPages(db, `${item.id}-ink`)) : pages;
  return { state: ink.some(Boolean) ? 'done' : state, unit: meta?.unit ?? 'part', pages: ink };
}

/** Whether an item's words can be used yet, kept up to date. Undefined while it is being looked up. */
export function useTextState(fileId: string | null): { state: TextState; done: number; total: number } | undefined {
  const db = useDb();
  const files = useFiles();
  const [found, setFound] = useState<{ fileId: string; state: TextState; done: number; total: number }>();
  useEffect(() => {
    if (!fileId) return;
    let stopped = false;
    const look = async () => {
      const [file, meta, here] = await Promise.all([db.files.get(fileId), readMeta(db, fileId), files.has(fileId)]);
      if (stopped || !file) return;
      const waiting = !meta || meta.state === 'waiting';
      const state = !hasText(formatOf(file)) ? 'unsupported' : waiting && !here ? 'missing' : (meta?.state ?? 'waiting');
      setFound({ fileId, state, done: meta?.done ?? 0, total: meta?.total ?? 0 });
    };
    void look();
    const off = onText((id) => id === fileId && void look());
    return () => {
      stopped = true;
      off();
    };
  }, [db, files, fileId]);
  return found?.fileId === fileId ? found : undefined;
}

/** Asks for this file to be read before the others. */
export const readFirst = (fileId: string) => readSoon(fileId);
