import { type Database, type InkPage, type Item, openDatabase, type Paper } from '@uninote/core';
import { byNotebook, docPageOf, inkText, wordsVersion } from '../ink/words';
import { INDEX_FORMAT, type SavedIndex, SearchIndex } from './engine';
import { Fresh } from './fresh';
import { makeSnippet, type Snippet } from './snippet';
import { plainText, splitText } from './text/split';
import { onText, readMeta, readPage, readPages, TEXT_VERSION, type TextUnit } from './text/store';
import { matchTitle, STOP_WORDS, wordsOf } from './words';

export interface FindRequest {
  type: 'find';
  query: string;
  paperId: string | null;
  limit: number;
}
export interface PassagesRequest {
  type: 'passages';
  query: string;
  paperIds?: string[];
  itemIds?: string[];
  limit: number;
}
export interface StatusRequest {
  type: 'status';
}
export interface FoundItem {
  item: Item;
  paper: Paper;
  /** Set when the words are inside it, rather than only in its name. */
  inside?: { page: number; unit: TextUnit; pages: number; snippet: Snippet; passage: string; /** Set when it is on a page the student put into a document: that page's id. */ own?: string };
}
export interface FoundPassage {
  itemId: string;
  paperId: string;
  title: string;
  page: number;
  unit: TextUnit;
  text: string;
  score: number;
}
export interface Status {
  pages: number;
  /** Still catching up with the library. */
  busy: boolean;
}
export type Answers = { find: { papers: Paper[]; items: FoundItem[] }; passages: FoundPassage[]; status: Status };
export type Request = { id: number } & (FindRequest | PassagesRequest | StatusRequest);
/** The first message: which library to search. */
export interface OpenRequest {
  library: string;
}

const AREA = 'search';
const KEY = 'index';

interface Library {
  papers: Map<string, Paper>;
  items: Item[];
  /** Items by where their words are kept: `f:<file>`, `n:<note>`, `r:<recording>` or `i:<notebook>`. A document that was written on has two. */
  bySource: Map<string, Item[]>;
  notes: Map<string, { version: string; body: string }>;
  /** Handwritten pages in order, by notebook. */
  ink: Map<string, InkPage[]>;
}

const sourceOf = (item: Item) => (item.recordingId ? `r:${item.recordingId}` : item.fileId ? `f:${item.fileId}` : item.noteId ? `n:${item.noteId}` : item.notebookId ? `i:${item.notebookId}` : '');

let opened: (state: State | Promise<State>) => void;
const ready = new Promise<State>((resolve) => (opened = resolve));
let latestFind = 0;

async function open(name: string) {
  const db = await openDatabase({ name });
  const saved = await db.local.get<SavedIndex>(AREA, KEY).catch(() => undefined);
  const index = new SearchIndex(saved?.format === INDEX_FORMAT ? saved : undefined);
  const state = { db, index, library: new Fresh(() => readLibrary(db)), busy: true };
  const catchUp = keepUp(state);
  db.onChange((tables) => {
    if (!['papers', 'items', 'notes', 'files', 'inkPages'].some((t) => tables.has(t as 'items'))) return;
    state.library.mark();
    catchUp(150);
  });
  onText(() => catchUp(50));
  catchUp(0);
  return state;
}
type State = Awaited<ReturnType<typeof open>>;

async function readLibrary(db: Database): Promise<Library> {
  const [papers, all, notes, inkPages] = await Promise.all([db.papers.list(), db.items.list(), db.notes.list(), db.inkPages.list()]);
  const ink = byNotebook(inkPages);
  const byId = new Map(papers.map((p) => [p.id, p]));
  const items = all.filter((i) => byId.has(i.paperId));
  const bySource = new Map<string, Item[]>();
  for (const item of items) {
    // See `notebookIdOf` in features/ink/document.ts.
    const written = `${item.id}-ink`;
    for (const source of [sourceOf(item), ink.has(written) ? `i:${written}` : '']) if (source) bySource.set(source, [...(bySource.get(source) ?? []), item]);
  }
  return { papers: byId, items, bySource, notes: new Map(notes.map((n) => [n.id, { version: n.updatedAt, body: n.body }])), ink };
}

/** Brings the index in line with the library, a file at a time, so that searches can run in between. */
function keepUp(state: { db: Database; index: SearchIndex; library: Fresh<Library>; busy: boolean }) {
  let timer = 0;
  let running = false;
  let again = false;
  let saving = 0;
  const run = async () => {
    if (running) {
      again = true;
      return;
    }
    running = true;
    state.busy = true;
    try {
      do {
        again = false;
        const { db, index } = state;
        const library = await state.library.get();
        for (const id of index.ids()) if (!library.bySource.has(id)) index.remove(id);
        for (const source of library.bySource.keys()) {
          if (again) break;
          const id = source.slice(2);
          if (source.startsWith('n:')) {
            const note = library.notes.get(id);
            if (note && index.version(source) !== note.version) index.put(source, note.version, notePages(note.body));
          } else if (source.startsWith('i:')) {
            const pages = library.ink.get(id) ?? [];
            const version = wordsVersion(pages);
            if (index.version(source) !== version) index.put(source, version, pages.map(inkText));
          } else if (source.startsWith('r:')) {
            // Asked each time, because a transcript can be corrected or made again.
            const meta = await readMeta(db, id);
            const version = `${TEXT_VERSION}/${meta?.stamp}`;
            if (meta?.state !== 'done') index.remove(source);
            else if (index.version(source) !== version) index.put(source, version, await readPages(db, id, meta.total));
          } else if (index.version(source) !== `${TEXT_VERSION}`) {
            const meta = await readMeta(db, id);
            if (meta?.state === 'done') index.put(source, `${TEXT_VERSION}`, await readPages(db, id, meta.total));
          }
        }
      } while (again);
    } catch (error) {
      console.warn('The search index could not be brought up to date.', error);
    }
    running = false;
    state.busy = false;
    clearTimeout(saving);
    // Folding in takes a moment, so wait for a pause. Whatever is not saved is indexed again next time.
    if (state.index.pending) saving = self.setTimeout(() => void save(), state.index.pending > 5000 ? 3000 : 30_000);
  };
  const save = async () => {
    if (running) return;
    try {
      await state.db.local.set(AREA, KEY, state.index.compact());
    } catch (error) {
      console.warn('The search index could not be saved. It will be made again next time.', error);
    }
  };
  return (wait: number) => {
    // Something has changed, so it is behind from now, not from when it starts.
    state.busy = true;
    clearTimeout(timer);
    timer = self.setTimeout(() => void run(), wait);
  };
}

const notePages = (body: string) => splitText(body).map(plainText);

async function pageOf({ db }: State, library: Library, item: Item, source: string, page: number): Promise<{ text: string; unit: TextUnit; pages: number; page: number; own?: string }> {
  const id = source.slice(2);
  if (source.startsWith('n:')) {
    const pages = notePages(library.notes.get(id)?.body ?? '');
    return { text: pages[page - 1] ?? '', unit: 'part', pages: pages.length, page };
  }
  if (source.startsWith('i:')) {
    const pages = library.ink.get(id) ?? [];
    const found = pages[page - 1];
    const text = found ? inkText(found) : '';
    if (item.notebookId === id) return { text, unit: 'page', pages: pages.length, page };
    // On a document, places are the document's own.
    const meta = item.fileId ? await readMeta(db, item.fileId) : undefined;
    return { text, unit: meta?.unit === 'slide' ? 'slide' : 'page', pages: meta?.total || 2, page: docPageOf(pages, page - 1), ...(found && !found.docPage ? { own: found.id } : {}) };
  }
  const [meta, text] = await Promise.all([readMeta(db, id), readPage(db, id, page)]);
  return { text: text ?? '', unit: meta?.unit ?? 'part', pages: meta?.total ?? 0, page };
}

async function find({ query, paperId, limit }: FindRequest, id: number): Promise<Answers['find']> {
  const state = await ready;
  const library = await state.library.get();
  // Someone typed another letter while this one waited.
  if (id < latestFind) return { papers: [], items: [] };
  const { index } = state;
  const typed = wordsOf(query);
  if (!typed.length) return { papers: [], items: [] };

  const papers = [...library.papers.values()]
    .map((paper) => ({ paper, score: matchTitle(typed, `${paper.name} ${paper.title}`) }))
    .filter((p) => p.score >= 0.4)
    .sort((a, b) => b.score - a.score || Number(!!a.paper.archivedAt) - Number(!!b.paper.archivedAt) || a.paper.position - b.paper.position)
    .slice(0, 3)
    .map((p) => p.paper);

  interface Row { item: Item; score: number; source: string; page?: number; best?: number }
  const rows = new Map<string, Row>();
  const bonus = (item: Item) => (item.paperId === paperId ? 1.3 : 1) * (library.papers.get(item.paperId)!.archivedAt ? 0.6 : 1);
  for (const item of library.items) {
    const score = matchTitle(typed, item.title);
    // Names that match come before contents, unless the name only nearly matches.
    if (score) rows.set(item.id, { item, source: sourceOf(item), score: (score >= 0.75 ? 100 : 5) * score * bonus(item) + (item.week ?? 0) / 100 });
  }
  const seen = new Set<string>();
  for (const hit of index.search(typed, { all: true, limit: limit * 12 })) {
    if (seen.has(hit.source)) continue;
    seen.add(hit.source);
    for (const item of library.bySource.get(hit.source) ?? []) {
      const row = rows.get(item.id);
      const score = hit.score * bonus(item);
      if (!row) rows.set(item.id, { item, source: hit.source, score, page: hit.page, best: score });
      else if (row.best === undefined) Object.assign(row, { score: row.score + score, source: hit.source, page: hit.page, best: score });
      // In a document and in the writing on it: open at the better one.
      else if (score > row.best) Object.assign(row, { score: row.score - row.best + score, source: hit.source, page: hit.page, best: score });
    }
  }
  const top = [...rows.values()].sort((a, b) => b.score - a.score || a.item.title.localeCompare(b.item.title)).slice(0, limit);
  const items = await Promise.all(
    top.map(async ({ item, source, page }): Promise<FoundItem> => {
      const found: FoundItem = { item, paper: library.papers.get(item.paperId)! };
      if (!page) return found;
      const { text, ...place } = await pageOf(state, library, item, source, page);
      const made = makeSnippet(text, typed);
      return made ? { ...found, inside: { ...place, ...made } } : found;
    }),
  );
  return { papers, items };
}

async function passages({ query, paperIds, itemIds, limit }: PassagesRequest): Promise<FoundPassage[]> {
  const state = await ready;
  const library = await state.library.get();
  const { index } = state;
  const all = wordsOf(query);
  const useful = all.filter((w) => !STOP_WORDS.has(w));
  const allowed = new Map<string, Item>();
  for (const [source, items] of library.bySource) {
    const item = items.find((i) => (!paperIds || paperIds.includes(i.paperId)) && (!itemIds || itemIds.includes(i.id)));
    if (item) allowed.set(source, item);
  }
  const hits = index.search(useful.length ? useful : all, { all: false, allow: (s) => allowed.has(s), limit, openEnded: false });
  return Promise.all(
    hits.map(async ({ source, page, score }) => {
      const item = allowed.get(source)!;
      const place = await pageOf(state, library, item, source, page);
      return { itemId: item.id, paperId: item.paperId, title: item.title, page: place.page, unit: place.unit, text: place.text, score };
    }),
  );
}

onmessage = async ({ data }: MessageEvent<OpenRequest | Request>) => {
  if ('library' in data) return opened(open(data.library));
  try {
    if (data.type === 'find') latestFind = data.id;
    const value =
      data.type === 'find' ? await find(data, data.id)
      : data.type === 'passages' ? await passages(data)
      : await ready.then((s): Status => ({ pages: s.index.pages, busy: s.busy }));
    postMessage({ id: data.id, value });
  } catch (error) {
    postMessage({ id: data.id, error: String((error as Error)?.message ?? error) });
  }
};
