import { currentTerm, type Database, type FileStore, type Item, type ItemKind, localDate, termMoment } from '@uninote/core';
import { isUninstalledIos, keepStorage } from '../../app/storage';
import { readItemText } from '../search/passages';
import { readSoon } from '../search/text/runner';
import { onText } from '../search/text/store';
import { fileSize, type Format, formatOf } from '../viewer/format';
import { guessFromName, guessFromText, titleFrom } from './guess';
import { addItem, deleteItems, restoreItems } from './items';
import { kindsFor } from './kinds';

/**
 * Files being added, shown in the tray. Kept outside React because the tray outlives the screen the
 * files were dropped on.
 */
export interface Entry {
  key: number;
  name: string;
  format: Format;
  state: 'waiting' | 'saving' | 'added' | 'already' | 'failed';
  /** What went wrong, or anything worth knowing. */
  message?: string;
  itemId?: string;
}
export interface Adding {
  /** Waiting to be told which paper. */
  asking: File[] | null;
  paperId: string | null;
  entries: Entry[];
  /** Whether a document was open, where the tray would be in the way later. */
  inViewer: boolean;
}

const NOTHING: Adding = { asking: null, paperId: null, entries: [], inViewer: false };
let state = NOTHING;
let count = 0;
const listeners = new Set<() => void>();
/** Items whose chips the student changed. What is found inside the file must not change them back. */
const chosen = new Set<string>();

export const adding = {
  get: () => state,
  subscribe: (listener: () => void) => {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  },
};
const set = (patch: Partial<Adding>) => {
  state = { ...state, ...patch };
  for (const listener of listeners) listener();
};
const patchEntry = (key: number, patch: Partial<Entry>) => set({ entries: state.entries.map((e) => (e.key === key ? { ...e, ...patch } : e)) });
export const closeTray = () => set(NOTHING);
export const markChosen = (itemId: string) => void chosen.add(itemId);

/** One write each, in order, so that several drops in a row cannot get mixed up. */
let queue = Promise.resolve();

export function addFiles(db: Database, files: FileStore, list: readonly File[], paperId: string | null, inViewer = false) {
  if (!list.length) return;
  if (!paperId) {
    set({ asking: [...(state.asking ?? []), ...list], inViewer });
    return;
  }
  const busy = state.entries.some((e) => e.state === 'waiting' || e.state === 'saving');
  const entries = list.map((f): Entry => ({ key: ++count, name: f.name, format: formatOf({ name: f.name, mime: f.type }), state: 'waiting' }));
  set({ asking: null, paperId, inViewer, entries: busy && state.paperId === paperId ? [...state.entries, ...entries] : entries });
  entries.forEach((entry, i) => {
    queue = queue.then(() => addOne(db, files, list[i]!, paperId, entry.key));
  });
  void queue.then(() => keepStorage());
}

const phone = () => isUninstalledIos() || /iPhone|iPad|Android/.test(navigator.userAgent);
/** Opening one is what limits its size, as viewers read the whole file into memory. */
const sizeLimit = () => (phone() ? 300e6 : 1.5e9);

async function addOne(db: Database, files: FileStore, file: File, paperId: string, key: number) {
  const fail = (message: string) => patchEntry(key, { state: 'failed', message });
  patchEntry(key, { state: 'saving' });
  try {
    if (file.size > sizeLimit()) {
      return fail(`Too large to keep here. It is ${fileSize(file.size)}, and the most is ${fileSize(sizeLimit())}.`);
    }
    // A folder looks like a file until someone tries to read it.
    try {
      await file.slice(0, 1).arrayBuffer();
    } catch {
      return fail('It could not be read. If it is a folder, open it and add the files inside.');
    }
    if (!file.size) return fail('It is empty, so there is nothing to add.');
    const { quota, usage } = (await navigator.storage?.estimate?.().catch(() => undefined)) ?? {};
    if (quota && usage !== undefined && file.size > quota - usage) return fail(NO_SPACE);

    // Audio becomes a recording, with a player and a transcript.
    const audio = formatOf({ name: file.name, mime: file.type }) === 'audio' ? await (await import('../recorder/import')).prepareAudio(file) : null;
    const { file: record } = await files.add(audio?.file ?? file, file.name);
    const twin = (await db.items.list({ where: { fileId: record.id } })).find((i) => i.paperId === paperId);
    if (twin) return patchEntry(key, { state: 'already', itemId: twin.id, message: `Already here as ${twin.title}` });

    const [paper, terms] = await Promise.all([db.papers.get(paperId), db.terms.list()]);
    const term = terms.find((t) => t.id === paper?.termId) ?? currentTerm(terms, localDate());
    const guess = guessFromName({ name: file.name, mime: file.type });
    const about = { paperId, title: titleFrom(file.name, file.type), week: guess.week !== undefined ? guess.week : term ? termMoment(term, localDate()).week : null };
    if (audio) {
      const { id } = await (await import('../recorder/import')).addRecording(db, record, { ...about, kind: kindsFor('recording').includes(guess.kind) ? guess.kind : 'lecture', seconds: audio.seconds, recordedAt: file.lastModified });
      return patchEntry(key, { state: 'added', itemId: id, format: 'audio' });
    }
    const item = await db.write((tx) => addItem(tx, { ...about, type: 'file', kind: guess.kind, fileId: record.id }));
    const format = formatOf(record);
    patchEntry(key, {
      state: 'added', itemId: item.id, format,
      ...(format === 'other' ? { message: 'Kept as it is. UniNote cannot show or search this type.' } : {}),
    });
    readSoon(record.id);
    if (guess.kind === 'other' || guess.week === undefined) lookInside(db, item, guess, format);
  } catch (error) {
    console.warn(error);
    fail(isFull(error) ? NO_SPACE : 'It could not be saved. Try adding it again.');
  }
}

const NO_SPACE = 'There is not enough space on this device. Empty Recently deleted or free some space, then try again.';
const isFull = (error: unknown) => /quota|space|full/i.test(`${(error as Error)?.name} ${(error as Error)?.message}`);

/** Once the words have been read, improves on what the name could not tell. */
function lookInside(db: Database, item: Item, guess: { kind: ItemKind; week: number | null | undefined }, format: Format) {
  const off = onText((fileId) => {
    if (fileId !== item.fileId) return;
    off();
    void (async () => {
      const text = await readItemText(db, item.id);
      if (text?.state !== 'done' || chosen.has(item.id)) return;
      const inside = guessFromText(text.pages, format);
      const patch = {
        ...(guess.kind === 'other' && inside.kind ? { kind: inside.kind } : {}),
        ...(guess.week === undefined && inside.week !== undefined && (inside.week !== null || guess.kind === 'other') ? { week: inside.week } : {}),
      };
      // Check again inside the write: the student may have just moved it.
      await db.write(async (tx) => {
        const now = await tx.items.get(item.id);
        if (now && now.kind === item.kind && now.week === item.week && now.paperId === item.paperId && !chosen.has(item.id)) await tx.items.update(item.id, patch);
      });
    })().catch(console.warn);
  });
  // Not everything can be read.
  setTimeout(off, 10 * 60_000);
}

/** Takes back everything in the tray that was added. */
export async function undoAdding(db: Database): Promise<{ count: number; redo: () => Promise<void> }> {
  await queue;
  const ids = state.entries.flatMap((e) => (e.state === 'added' && e.itemId ? [e.itemId] : []));
  await deleteItems(db, ids);
  closeTray();
  return { count: ids.length, redo: () => restoreItems(db, ids) };
}
