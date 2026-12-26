import { type Database, type Hlc, type ItemKind, newId, type Note } from '@uninote/core';
import { addItem } from '../papers/items';
import { draftKey, draftKeys } from './drafts';

export const UNTITLED = 'Untitled note';

/** Makes an empty note in a paper, optionally pinned to a document. Returns the id of its item. */
export async function newNote(
  db: Database,
  { paperId, week, pinnedTo = null, title = '', body = '', kind = 'note' }: { paperId: string; week: number | null; pinnedTo?: string | null; title?: string; body?: string; kind?: ItemKind },
): Promise<string> {
  return db.write(async (tx) => {
    const note = await tx.notes.create({ title, body, paperId, itemId: pinnedTo });
    return (await addItem(tx, { paperId, type: 'note', kind, title: title || UNTITLED, week, noteId: note.id })).id;
  });
}

export interface NoteEdit {
  id: string;
  /** The text this edit started from. */
  base: string;
  body: string;
  /** Text of ours that was still being saved. It may have arrived or not, and is not someone else's change. */
  sent?: string;
  /** Left out when the title was not touched. */
  title?: string;
}

/** A name for a note that was never given one: its first words. */
export function nameFrom(title: string, body: string): string {
  const first = body.split('\n').map((l) => l.replace(/^[\s#>*+-]+(\[[ xX]\]\s*)?|[*_`~$]/g, '').trim()).find(Boolean) ?? '';
  return title.trim() || (first.length > 60 ? `${first.slice(0, 60).replace(/\s\S*$/, '')}…` : first) || UNTITLED;
}

/**
 * Saves an edit. If the note changed underneath, in another tab or by sync, that text is kept as a
 * conflict copy, the same way sync does it. Nothing typed anywhere is dropped.
 */
export async function saveNote(db: Database, { id, base, body, sent, title }: NoteEdit): Promise<Note | undefined> {
  return db.write(async (tx) => {
    const now = await tx.notes.get(id, { deleted: 'include' });
    if (!now) return undefined;
    // When only the title was changed, the text is left as it is.
    const next = body === base ? now.body : body;
    if (![base, next, sent].includes(now.body)) await tx.notes.create({ body: now.body, conflictOf: id });
    const saved = await tx.notes.update(id, { ...(next === now.body ? {} : { body: next }), ...(title === undefined ? {} : { title }) });
    const name = nameFrom(saved.title, next);
    for (const item of await tx.items.list({ where: { noteId: id } })) if (item.title !== name) await tx.items.update(item.id, { title: name });
    return saved;
  });
}

/** Drafts survive a closed tab because, unlike the database, they can be written in an instant. */
function keepDraft(library: string, edit: NoteEdit) {
  try {
    localStorage.setItem(draftKey(library, edit.id), JSON.stringify(edit));
  } catch {
    // Too large or blocked. The save to the database was started as well.
  }
}
function dropDraft(library: string, id: string, body: string) {
  try {
    const key = draftKey(library, id);
    const kept = localStorage.getItem(key);
    if (kept && (JSON.parse(kept) as NoteEdit).body === body) localStorage.removeItem(key);
  } catch {
    // Nothing to drop.
  }
}

let recovered: Promise<void> | undefined;
/** Saves anything typed just before the app was closed. Editors wait for this, so it runs before a note opens. */
export function recoverDrafts(db: Database): Promise<void> {
  recovered ??= (async () => {
    for (const key of draftKeys(db.idb.name)) {
      try {
        await saveNote(db, JSON.parse(localStorage.getItem(key)!) as NoteEdit);
        localStorage.removeItem(key);
      } catch (error) {
        console.warn('A draft could not be saved yet. It is kept for next time.', error);
      }
    }
  })().catch(console.warn);
  return recovered;
}

export type SaveState = 'saved' | 'saving' | 'failed';
const WAIT = 250;
const RETRY = 5000;

/** Saves one open note as it is typed in: shortly after each change, and at once when leaving. */
export class NoteSaver {
  state: SaveState = 'saved';
  private base: string;
  private stamp: Hlc;
  private read: (() => string) | null = null;
  private title: string | undefined;
  /** On its way to the database. Closing the tab can stop it there. */
  private sending: { body: string; title: string | undefined } | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private work: Promise<void> = Promise.resolve();
  private readonly db: Database;
  private readonly id: string;
  private readonly onState: (state: SaveState) => void;

  constructor(db: Database, note: Pick<Note, 'id' | 'body' | 'updatedAt'>, onState: (state: SaveState) => void = () => undefined) {
    this.db = db;
    this.id = note.id;
    this.base = note.body;
    this.stamp = note.updatedAt;
    this.onState = onState;
  }

  get dirty() {
    return this.read !== null || this.title !== undefined || this.state !== 'saved';
  }

  /** `read` gives the text when it is time to save, so typing does not pay for it on each key. */
  change(read: () => string) {
    this.read = read;
    this.soon(WAIT);
  }
  rename(title: string) {
    this.title = title;
    this.soon(WAIT);
  }

  /** Whether a version from the database is newer than what is open, and safe to show instead. */
  accept(note: Pick<Note, 'body' | 'updatedAt'>): boolean {
    if (this.dirty || note.updatedAt <= this.stamp) return false;
    this.stamp = note.updatedAt;
    const changed = note.body !== this.base;
    this.base = note.body;
    return changed;
  }

  /** For when the page is about to go away. Does not wait for anything. */
  leave() {
    if (!this.dirty) return;
    const { sending } = this;
    const title = this.title ?? sending?.title;
    keepDraft(this.db.idb.name, {
      id: this.id, base: this.base, body: this.read?.() ?? sending?.body ?? this.base,
      ...(sending ? { sent: sending.body } : {}), ...(title === undefined ? {} : { title }),
    });
    void this.flush();
  }

  flush(): Promise<void> {
    clearTimeout(this.timer);
    this.work = this.work.then(() => this.save());
    return this.work;
  }

  private soon(wait: number) {
    if (this.state === 'saved') this.set('saving');
    // Not put off by more typing, so there is never much that is not saved.
    this.timer ??= setTimeout(() => {
      this.timer = undefined;
      void this.flush();
    }, wait);
  }

  private async save() {
    this.timer = undefined;
    const { read, title } = this;
    if (!read && title === undefined) return;
    this.read = null;
    this.title = undefined;
    const body = read ? read() : this.base;
    this.sending = { body, title };
    try {
      const saved = await saveNote(this.db, { id: this.id, base: this.base, body, ...(title === undefined ? {} : { title }) });
      this.base = body;
      if (saved) this.stamp = saved.updatedAt;
      dropDraft(this.db.idb.name, this.id, body);
      if (!this.read && this.title === undefined) this.set('saved');
    } catch (error) {
      console.warn('The note could not be saved.', error);
      // Put it back, unless something newer was typed meanwhile, and keep trying.
      this.read ??= () => body;
      this.title ??= title;
      keepDraft(this.db.idb.name, { id: this.id, base: this.base, body, ...(title === undefined ? {} : { title }) });
      this.set('failed');
      this.soon(RETRY);
    } finally {
      this.sending = null;
    }
  }

  private set(state: SaveState) {
    this.state = state;
    this.onState(state);
  }
}

/** Pins a note to a document, or with null, to its paper only. */
export async function pinNote(db: Database, noteId: string, itemId: string | null): Promise<() => Promise<unknown>> {
  const before = (await db.notes.get(noteId))?.itemId ?? null;
  await db.notes.update(noteId, { itemId });
  return () => db.notes.update(noteId, { itemId: before });
}

const openNotes = new Set<string>();
export const opened = (noteId: string) => void openNotes.add(noteId);

/** A note that was opened and left with nothing in it goes away by itself, without a trace. */
export function closed(db: Database, noteId: string, itemId: string) {
  openNotes.delete(noteId);
  setTimeout(() => {
    if (openNotes.has(noteId)) return;
    void db.write(async (tx) => {
      const [note, item] = [await tx.notes.get(noteId), await tx.items.get(itemId)];
      if (!note || !item || note.title.trim() || note.body.trim() || item.title !== UNTITLED) return;
      if ((await tx.notes.list({ where: { conflictOf: noteId } })).length) return;
      await tx.notes.remove(noteId);
      await tx.items.update(itemId, { purgedAt: Date.now() });
      await tx.items.remove(itemId);
    }).catch(console.warn);
  }, 1000);
}

/** Keeps the version that was chosen. Each returns a way to undo it. */
export const conflicts = {
  async keepMine(db: Database, copy: Note) {
    await db.notes.remove(copy.id);
    return () => db.notes.restore(copy.id);
  },
  async keepOther(db: Database, note: Note, copy: Note) {
    const set = (body: string, gone: boolean) =>
      db.write(async (tx) => {
        await tx.notes.update(note.id, { body });
        await (gone ? tx.notes.remove(copy.id) : tx.notes.restore(copy.id));
      });
    await set(copy.body, true);
    return () => set(note.body, false);
  },
  /** The other version becomes a note of its own beside this one. */
  async keepBoth(db: Database, note: Note, copy: Note) {
    const itemId = newId();
    await db.write(async (tx) => {
      const [own] = await tx.items.list({ where: { noteId: note.id } });
      const title = `${own?.title ?? nameFrom(note.title, note.body)} (other version)`;
      await tx.notes.update(copy.id, { conflictOf: null, title, paperId: note.paperId, itemId: note.itemId });
      const paperId = own?.paperId ?? note.paperId;
      if (paperId) await addItem(tx, { id: itemId, paperId, type: 'note', kind: 'note', title, week: own?.week ?? null, noteId: copy.id });
    });
    return () =>
      db.write(async (tx) => {
        await tx.notes.update(copy.id, { conflictOf: note.id, title: '', paperId: null, itemId: null });
        if (await tx.items.get(itemId)) await tx.items.remove(itemId);
      });
  },
};
