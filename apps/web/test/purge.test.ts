import 'fake-indexeddb/auto';
import { type Database, hlcTime, newId, openDatabase } from '@uninote/core';
import { deletePage, loadDoc, PageDoc, rescuePages, writeSaves } from '@uninote/ink';
import { beforeEach, expect, it } from 'vitest';
import { ensurePage, notebookIdOf, pageIdOf } from '../src/features/ink/document';
import { checkIn, purgeInk } from '../src/features/ink/purge';
import { deleteItems, emptyDeleted, moveItems, restoreItems } from '../src/features/papers/items';

const DAY = 86_400_000;
let db: Database;
let paperId: string;
beforeEach(async () => {
  db = await openDatabase({ name: `purge-${newId()}` });
  paperId = (await db.papers.create({ name: 'CS101', colour: 'blue' } as never)).id;
});

async function write(pageId: string) {
  const doc = new PageDoc();
  doc.change([{ kind: 'text', layer: 0, at: Date.now(), x: 1, y: 1, width: 90, size: 12, colour: '#0b0b0b', text: 'Heaps' }]);
  const [erased] = doc.change([{ kind: 'text', layer: 0, at: Date.now(), x: 1, y: 40, width: 90, size: 12, colour: '#0b0b0b', text: 'Oops' }]);
  doc.change([], [erased!.id]);
  await db.write((tx) => writeSaves(tx, pageId, doc.takeSaves()));
}
async function notebook() {
  const book = await db.notebooks.create({ paperId });
  const page = await db.inkPages.create({ notebookId: book.id, position: 1, width: 595, height: 842, typed: 'Heaps' });
  await write(page.id);
  const item = await db.items.create({ paperId, title: 'Heaps', type: 'notebook', kind: 'note', notebookId: book.id } as never);
  return { item, page };
}
const size = async (pageId: string) => (await loadDoc(db, pageId)).size;
const files = { clean: async () => 0 } as never;

it('frees ink only once nobody can bring it back', async () => {
  const kept = await notebook();
  const gone = await notebook();
  await deleteItems(db, [gone.item.id]);
  expect(await purgeInk(db, Date.now() + 50 * DAY)).toBe(0);
  await emptyDeleted(db, files);
  // Another device may still have it, and have brought it back.
  expect(await purgeInk(db, Date.now() + 20 * DAY)).toBe(0);
  expect(await size(gone.page.id)).toBe(1);
  expect(await purgeInk(db, Date.now() + 31 * DAY)).toBeGreaterThan(0);
  expect(await size(gone.page.id)).toBe(0);
  const chunk = (await db.inkChunks.list({ where: { pageId: gone.page.id } }))[0]!;
  // The record and its fields stay, so that a late copy cannot fill them again.
  expect(chunk.p0).toBe('');
  expect((await db.inkPages.get(gone.page.id))!.typed).toBe('');
  expect(await size(kept.page.id)).toBe(1);
  expect(await purgeInk(db, Date.now() + 31 * DAY)).toBe(0);
});
it('also frees it when it was only deleted, much later', async () => {
  const { item, page } = await notebook();
  await deleteItems(db, [item.id]);
  expect(await purgeInk(db, Date.now() + 61 * DAY)).toBeGreaterThan(0);
  expect(await size(page.id)).toBe(0);
});
it('waits until this device knows what the others did, and leaves alone what was brought back', async () => {
  const { item, page } = await notebook();
  await deleteItems(db, [item.id]);
  const later = Date.now() + 90 * DAY;
  await db.local.set('sync', 'state', { account: 'a', lastSyncedAt: later - DAY });
  expect(await purgeInk(db, later)).toBe(0);
  await db.local.set('sync', 'state', { account: 'a', lastSyncedAt: later - 1000 });
  await restoreItems(db, [item.id]);
  expect(await purgeInk(db, later)).toBe(0);
  expect(await size(page.id)).toBe(1);
});
it('treats writing on a document like the document', async () => {
  const item = await db.items.create({ paperId, title: 'Slides', type: 'file', kind: 'lecture', fileId: 'f'.repeat(64) } as never);
  const page = { id: pageIdOf(item.id, 2), position: 2, width: 595, height: 842, docPage: 2 } as never;
  await db.write((tx) => ensurePage(tx, item.id, page));
  // Twice, as two devices that both began offline do.
  await db.write((tx) => ensurePage(tx, item.id, page));
  await write(pageIdOf(item.id, 2));
  const other = await db.papers.create({ name: 'CS102', colour: 'red' } as never);
  const undo = await moveItems(db, [item.id], { paperId: other.id });
  expect((await db.notebooks.get(notebookIdOf(item.id)))!.paperId).toBe(other.id);
  await undo();
  expect((await db.notebooks.get(notebookIdOf(item.id)))!.paperId).toBe(paperId);
  await deleteItems(db, [item.id]);
  expect(hlcTime((await db.items.get(item.id, { deleted: 'include' }))!.deletedAt!).getTime()).toBeGreaterThan(0);
  expect(await purgeInk(db, Date.now() + 61 * DAY)).toBeGreaterThan(0);
  expect(await size(pageIdOf(item.id, 2))).toBe(0);
});
it('waits for a device that has been offline since before it was deleted', async () => {
  const { item, page } = await notebook();
  await db.devices.put('phone', { seenAt: Date.now() - DAY });
  await deleteItems(db, [item.id]);
  // Two months on, the phone may have brought the notebook back and not said so yet.
  expect(await purgeInk(db, Date.now() + 90 * DAY)).toBe(0);
  // Heard from, but on a day when it could still have been brought back afterwards.
  await db.devices.put('phone', { seenAt: Date.now() + 29 * DAY });
  expect(await purgeInk(db, Date.now() + 90 * DAY)).toBe(0);
  expect(await size(page.id)).toBe(1);
  await db.devices.put('phone', { seenAt: Date.now() + 31 * DAY });
  expect(await purgeInk(db, Date.now() + 90 * DAY)).toBeGreaterThan(0);
});
it('does not wait for ever for a device that was lost', async () => {
  const { item } = await notebook();
  await db.devices.put('stolen', { seenAt: Date.now() });
  await deleteItems(db, [item.id]);
  expect(await purgeInk(db, Date.now() + 300 * DAY)).toBe(0);
  expect(await purgeInk(db, Date.now() + 366 * DAY)).toBeGreaterThan(0);
});
it('frees single pages that were deleted, but not one that was written on since', async () => {
  const { item, page } = await notebook();
  const add = async (position: number) => {
    const made = await db.inkPages.create({ notebookId: item.notebookId!, position, width: 595, height: 842 });
    await write(made.id);
    return made.id;
  };
  const [gone, late] = [await add(2), await add(3)];
  await deletePage(db, gone);
  await deletePage(db, late);
  await write(late);
  expect(await purgeInk(db, Date.now() + 59 * DAY)).toBe(0);
  expect(await purgeInk(db, Date.now() + 61 * DAY)).toBeGreaterThan(0);
  expect([await size(page.id), await size(gone), await size(late)]).toEqual([1, 0, 2]);
  expect((await rescuePages(db, item.notebookId!)).map((p) => p.id)).toEqual([late]);
});
it('checks in once a day, and only with an account', async () => {
  await checkIn(db);
  expect(await db.devices.list()).toEqual([]);
  const at = Date.now();
  const synced = (lastSyncedAt: number) => db.local.set('sync', 'state', { account: 'a', lastSyncedAt });
  await synced(at);
  await checkIn(db);
  await synced(at + 1000);
  await checkIn(db);
  expect((await db.devices.get(db.deviceId))!.seenAt).toBe(at);
  await synced(at + 2 * DAY);
  await checkIn(db);
  expect((await db.devices.get(db.deviceId))!.seenAt).toBe(at + 2 * DAY);
});
