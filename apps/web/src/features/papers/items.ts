import { type Database, type FileStore, hlcTime, type Item, type ItemKind, type Paper, type Reader, TABLE_NAMES, type Writer } from '@uninote/core';
import { dropText } from '../search/text/store';

/** Everything that changes items in bulk. Each returns a way to undo exactly what it did. */
export type Undo = () => Promise<unknown>;

export interface MovePatch {
  paperId?: string;
  week?: number | null;
  kind?: ItemKind;
}

const lastPosition = async (tx: Reader, paperId: string) =>
  Math.max(-1, ...(await tx.items.list({ where: { paperId } })).map((i) => i.position));

/** Puts a new item at the end of its paper. */
export async function addItem(tx: Writer, item: Parameters<Writer['items']['create']>[0]): Promise<Item> {
  return tx.items.create({ position: (await lastPosition(tx, item.paperId)) + 1, ...item });
}

/** Moves items to another paper or week, or changes what type they are. */
export async function moveItems(db: Database, ids: readonly string[], patch: MovePatch): Promise<Undo> {
  const before = await db.write(async (tx) => {
    const old: Item[] = [];
    let position = patch.paperId ? await lastPosition(tx, patch.paperId) : 0;
    const move = async (item: Item) => {
      if (old.some((o) => o.id === item.id)) return;
      old.push(item);
      const elsewhere = patch.paperId !== undefined && patch.paperId !== item.paperId;
      await tx.items.update(item.id, {
        ...(patch.week !== undefined ? { week: patch.week } : {}),
        // A note, recording or link is always that.
        ...(patch.kind && item.type === 'file' ? { kind: patch.kind } : {}),
        ...(elsewhere ? { paperId: patch.paperId!, position: ++position } : {}),
      });
      if (!elsewhere) return;
      await setOwnerPaper(tx, item, patch.paperId!);
      // Notes pinned to a document go with it.
      for (const note of await tx.notes.list({ where: { itemId: item.id } })) {
        for (const own of await tx.items.list({ where: { noteId: note.id } })) if (own.paperId === item.paperId) await move(own);
      }
    };
    for (const id of ids) {
      const item = await tx.items.get(id);
      if (item) await move(item);
    }
    return old;
  });
  return () =>
    db.write(async (tx) => {
      for (const { id, paperId, week, kind, position } of before) {
        const item = await tx.items.update(id, { paperId, week, kind, position });
        await setOwnerPaper(tx, item, paperId);
      }
    });
}

async function setOwnerPaper(tx: Writer, item: Item, paperId: string) {
  if (item.noteId) await tx.notes.update(item.noteId, { paperId });
  if (item.recordingId) await tx.recordings.update(item.recordingId, { paperId });
}

export async function renameItem(db: Database, item: Item, title: string): Promise<Undo> {
  const set = (to: string) =>
    db.write(async (tx) => {
      await tx.items.update(item.id, { title: to });
      if (item.noteId) await tx.notes.update(item.noteId, { title: to });
      if (item.recordingId) await tx.recordings.update(item.recordingId, { title: to });
    });
  await set(title);
  return () => set(item.title);
}

/** Handwriting arrives with milestone 12. Until then this table does not exist. */
interface MayHaveInk {
  inkChunks?: { list(options: { deleted: 'include' }): Promise<{ files: string[] }[]> };
}

/** Says whether anything still shows a file: an item, a recording, or a picture in a note or on a handwritten page. */
function usage(tx: Reader) {
  let drawn: Promise<Set<string>> | undefined;
  return async (fileId: string): Promise<boolean> => {
    if ((await tx.items.list({ where: { fileId } })).length || (await tx.recordings.list({ where: { fileId } })).length) return true;
    if ((await tx.notes.list()).some((n) => n.body.includes(fileId))) return true;
    const ink = (tx as unknown as MayHaveInk).inkChunks;
    if (!ink) return false;
    // Read once, because there can be a lot of ink. Deleted pages count, since they can come back.
    drawn ??= ink.list({ deleted: 'include' }).then((all) => new Set(all.flatMap((c) => c.files)));
    return (await drawn).has(fileId);
  };
}

/** Moves items to Recently deleted. */
export async function deleteItems(db: Database, ids: readonly string[]): Promise<Undo> {
  await db.write(async (tx) => {
    const fileIds = new Set<string>();
    for (const id of ids) {
      const item = await tx.items.get(id);
      if (!item) continue;
      await tx.items.remove(id);
      if (item.noteId) await tx.notes.remove(item.noteId);
      if (item.recordingId) await tx.recordings.remove(item.recordingId);
      if (item.fileId) fileIds.add(item.fileId);
    }
    const inUse = usage(tx);
    for (const id of fileIds) if ((await tx.files.get(id)) && !(await inUse(id))) await tx.files.remove(id);
  });
  return () => restoreItems(db, ids);
}

export async function restoreItems(db: Database, ids: readonly string[]): Promise<void> {
  await db.write(async (tx) => {
    for (const id of ids) {
      const item = await tx.items.get(id, { deleted: 'include' });
      if (!item || item.purgedAt) continue;
      await tx.items.restore(id);
      if (item.noteId) await tx.notes.restore(item.noteId);
      if (item.recordingId) await tx.recordings.restore(item.recordingId);
      if (item.fileId) await tx.files.restore(item.fileId);
    }
  });
}

/** How long deleted things can be brought back. */
export const KEEP_DAYS = 30;
const KEEP_MS = KEEP_DAYS * 86_400_000;

export interface Deleted {
  items: { item: Item; paper: Paper; at: number }[];
  papers: { paper: Paper; at: number }[];
}

export async function listDeleted(db: Reader): Promise<Deleted> {
  const since = Date.now() - KEEP_MS;
  const [items, papers] = await Promise.all([db.items.list({ deleted: 'only' }), db.papers.list({ deleted: 'include' })]);
  const byId = new Map(papers.map((p) => [p.id, p]));
  const at = (r: Item | Paper) => hlcTime(r.deletedAt!).getTime();
  const newest = (a: { at: number }, b: { at: number }) => b.at - a.at;
  return {
    items: items
      .filter((i) => !i.purgedAt && at(i) > since && byId.has(i.paperId) && !byId.get(i.paperId)!.deletedAt)
      .map((item) => ({ item, paper: byId.get(item.paperId)!, at: at(item) }))
      .sort(newest),
    papers: papers
      .filter((p) => p.deletedAt && !p.purgedAt && at(p) > since)
      .map((paper) => ({ paper, at: at(paper) }))
      .sort(newest),
  };
}

/** Brings back a paper with everything that was deleted along with it, but not what was deleted before. */
export async function restorePaper(db: Database, id: string): Promise<void> {
  await db.write(async (tx) => {
    const paper = await tx.papers.get(id, { deleted: 'include' });
    if (!paper?.deletedAt || paper.purgedAt) return;
    const at = hlcTime(paper.deletedAt).getTime();
    // Deleting a paper is one write, so its records carry the same moment, give or take a slow device.
    const together = (r: { deletedAt: string | null }) => !!r.deletedAt && Math.abs(hlcTime(r.deletedAt).getTime() - at) < 5000;
    const decks = new Set<string>();
    for (const table of TABLE_NAMES) {
      if (['papers', 'terms', 'files', 'settings', 'cards', 'reviews'].includes(table)) continue;
      for (const r of (await tx[table].list({ deleted: 'only' })) as { id: string; paperId?: string | null; deletedAt: string | null }[]) {
        if (r.paperId !== id || !together(r)) continue;
        await tx[table].restore(r.id);
        if (table === 'decks') decks.add(r.id);
      }
    }
    for (const table of ['cards', 'reviews'] as const) {
      for (const r of await tx[table].list({ deleted: 'only' })) if (decks.has(r.deckId) && together(r)) await tx[table].restore(r.id);
    }
    await tx.papers.restore(id);
  });
}

/** Empties Recently deleted and frees the space. This cannot be undone. Returns bytes freed. */
export async function emptyDeleted(db: Database, files: FileStore): Promise<number> {
  await db.write(async (tx) => {
    const now = Date.now();
    const fileIds = new Set<string>();
    for (const item of await tx.items.list({ deleted: 'only' })) {
      if (!item.purgedAt) await tx.items.update(item.id, { purgedAt: now });
      if (item.fileId) fileIds.add(item.fileId);
    }
    for (const paper of await tx.papers.list({ deleted: 'only' })) if (!paper.purgedAt) await tx.papers.update(paper.id, { purgedAt: now });
    // Deleting a paper leaves its files, because another paper may use them.
    const inUse = usage(tx);
    for (const id of fileIds) if ((await tx.files.get(id)) && !(await inUse(id))) await tx.files.remove(id);
  });
  return dropFiles(db, files, Date.now() + 1000);
}

/** Frees files deleted more than `KEEP_DAYS` ago. Runs quietly now and then. */
export async function tidyUp(db: Database, files: FileStore): Promise<void> {
  const before = Date.now() - KEEP_MS;
  const [items, live] = await Promise.all([db.items.list({ deleted: 'only' }), db.files.list()]);
  const old = new Set(items.filter((i) => i.fileId && hlcTime(i.deletedAt!).getTime() < before).map((i) => i.fileId));
  const left = live.filter((f) => old.has(f.id));
  if (left.length) {
    await db.write(async (tx) => {
      const inUse = usage(tx);
      for (const f of left) if (!(await inUse(f.id))) await tx.files.remove(f.id);
    });
  }
  await dropFiles(db, files, before);
}

async function dropFiles(db: Database, files: FileStore, before: number): Promise<number> {
  const freed = await files.clean(before);
  for (const f of await db.files.list({ deleted: 'only' })) if (hlcTime(f.deletedAt!).getTime() < before) await dropText(db, f.id);
  return freed;
}
