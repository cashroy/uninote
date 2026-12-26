import type { Database, InkPage, NewRecord, Patch, Writer } from '@uninote/core';
import { type ChunkData, countParts, tidyParts } from './chunks';
import { type Hearing, PageDoc, type Save } from './doc';
import { typedText, writing } from './words';

/** Ink is written this long after the first unsaved stroke, so a second is never lost. */
const SAVE_AFTER = 400;
/** Worth a write only when it frees this many characters. */
const TIDY_FROM = 4000;

export type SaveState = 'saved' | 'saving' | 'failed';

/** Joins a page in memory to the database: loads it, saves it, and brings in changes from elsewhere. */
export class PageSession {
  readonly doc: PageDoc;
  readonly pageId: string;
  private readonly db: Database;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private busy: Promise<void> = Promise.resolve();
  private stopped = false;
  private stops: (() => void)[] = [];
  /** Runs in the same write as the first ink, for a page whose record is only made once there is ink on it. */
  private before: ((tx: Writer) => Promise<unknown>) | undefined;
  /** What was last known to be typed here, and whether there is writing. */
  private words = '';
  state: SaveState = 'saved';
  onState: ((state: SaveState, error?: unknown) => void) | null = null;

  private constructor(db: Database, pageId: string) {
    this.db = db;
    this.pageId = pageId;
    this.doc = new PageDoc();
  }

  static async open(db: Database, pageId: string, { before, hearing }: { before?: (tx: Writer) => Promise<unknown>; hearing?: () => Hearing | null } = {}): Promise<PageSession> {
    const session = new PageSession(db, pageId);
    session.before = before;
    session.doc.hearing = hearing ?? null;
    // Listen before reading, so nothing can slip in between.
    let missed = false;
    const reload = async () => void session.doc.merge(await session.chunks());
    session.stops.push(db.onChange((tables) => {
      if (tables.has('inkChunks')) void (missed = true, session.busy.then(reload).catch((e) => console.error(e)));
    }));
    await reload();
    if (missed) await reload();
    session.words = wordsOn(session.doc);
    session.stops.push(session.doc.onChange(({ remote }) => {
      if (!remote) session.schedule();
    }));
    return session;
  }

  private chunks() {
    return this.db.inkChunks.list({ where: { pageId: this.pageId } }) as Promise<ChunkData[]>;
  }

  private schedule() {
    this.set('saving');
    this.timer ??= setTimeout(() => void this.flush(), SAVE_AFTER);
  }
  private set(state: SaveState, error?: unknown) {
    if (state === this.state && !error) return;
    this.state = state;
    this.onState?.(state, error);
  }

  /** Save now. Resolves when it is stored. Never throws: a failure is reported and tried again. */
  flush(): Promise<void> {
    clearTimeout(this.timer);
    this.timer = undefined;
    this.busy = this.busy.then(async () => {
      const saves = this.doc.takeSaves();
      if (!saves.length) return;
      const words = wordsOn(this.doc);
      try {
        await this.db.write(async (tx) => {
          await this.before?.(tx);
          await writeSaves(tx, this.pageId, saves);
          if (words !== this.words) await keepWords(tx, this.pageId, words);
        });
        this.before = undefined;
        this.words = words;
        if (!this.doc.unsaved) this.set('saved');
      } catch (error) {
        this.doc.unsave(saves);
        this.set('failed', error);
        if (!this.stopped) this.timer ??= setTimeout(() => void this.flush(), 5000);
      }
    });
    return this.busy;
  }

  /** Save, stop listening, and make room if much of what is stored has been erased. */
  async close(): Promise<void> {
    this.stopped = true;
    for (const stop of this.stops.splice(0)) stop();
    await this.flush();
    if (!this.doc.unsaved) await tidyPage(this.db, this.pageId, this.doc);
  }
}

const wordsOn = (doc: PageDoc) => `${writing(doc).length ? '1' : '0'}${typedText(doc)}`;
/** Keeps what search looks through in step with the page. Words read from writing that is all gone go too. */
async function keepWords(tx: Writer, pageId: string, words: string) {
  const page = await tx.inkPages.get(pageId);
  if (page) await tx.inkPages.update(pageId, { typed: words.slice(1), ...(words[0] === '0' && page.reading ? { reading: null } : {}) });
}

export async function writeSaves(tx: Writer, pageId: string, saves: readonly Save[]): Promise<void> {
  for (const { chunk, startedAt, key, data, files, heard } of saves) {
    const existing = await tx.inkChunks.get(chunk);
    const sound = heard.length ? { heard } : {};
    if (existing) {
      const all = [...new Set([...existing.files, ...files])];
      await tx.inkChunks.update(chunk, { [key]: data, ...sound, ...(all.length > existing.files.length ? { files: all } : {}) } as Patch<'inkChunks'>);
    } else await tx.inkChunks.create({ id: chunk, pageId, startedAt, files, ...sound, [key]: data } as NewRecord<'inkChunks'>);
  }
}

export async function tidyPage(db: Database, pageId: string, doc: PageDoc, from = TIDY_FROM): Promise<number> {
  const work = tidyParts((await db.inkChunks.list({ where: { pageId } })) as ChunkData[], (id) => doc.isGone(id));
  const saved = work.reduce((sum, w) => sum + w.saved, 0);
  if (saved < from) return 0;
  await db.write(async (tx) => {
    for (const { chunk, parts } of work) await tx.inkChunks.update(chunk, parts as Patch<'inkChunks'>);
  });
  return saved;
}

/** Read a page without opening it for writing. */
export async function loadDoc(db: Pick<Database, 'inkChunks'>, pageId: string): Promise<PageDoc> {
  const doc = new PageDoc();
  doc.merge((await db.inkChunks.list({ where: { pageId } })) as ChunkData[]);
  return doc;
}

export async function deletePage(db: Database, id: string): Promise<void> {
  await db.write(async (tx) => {
    const parts = countParts(await tx.inkChunks.list({ where: { pageId: id } }));
    await tx.inkPages.update(id, { partsWhenDeleted: parts });
    await tx.inkPages.remove(id);
  });
}

/**
 * Bring back pages that were deleted on one device while another was still writing on them, so that
 * nothing written is lost. Returns the pages that came back.
 */
export async function rescuePages(db: Database, notebookId: string): Promise<InkPage[]> {
  const deleted = await db.inkPages.list({ where: { notebookId }, deleted: 'only' });
  const back: InkPage[] = [];
  for (const page of deleted) {
    if (page.partsWhenDeleted === null) continue;
    const chunks = await db.inkChunks.list({ where: { pageId: page.id } });
    if (countParts(chunks) > page.partsWhenDeleted) {
      await db.inkPages.restore(page.id);
      back.push(page);
    }
  }
  return back;
}
