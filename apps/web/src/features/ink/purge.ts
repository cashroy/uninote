import { type Database, hlcTime, type InkChunk, type Item } from '@uninote/core';

/**
 * Frees the ink of handwriting that nobody can bring back any more. Deleting a notebook only marks it, and its strokes
 * would otherwise stay on every device and in Drive for good.
 *
 * A piece of ink keeps its record and gets empty parts, which every device then takes over. Taking the parts away
 * instead would let a late copy fill them again. That makes this final everywhere, so it waits: another device may have
 * brought the notebook back and not been online since.
 */
const DAY = 86_400_000;
/** After it was emptied from Recently deleted. */
const AFTER_EMPTYING = 30 * DAY;
/** After it was deleted. For the first 30 days it can be brought back. */
const AFTER_DELETING = 60 * DAY;
/** With an account, what other devices did must be known first. */
const FRESH = 10 * 60_000;
const PART = /^p\d+$/;

const isOver = (item: Item, now: number) =>
  !!item.deletedAt && (now - hlcTime(item.deletedAt).getTime() > AFTER_DELETING || (!!item.purgedAt && now - item.purgedAt > AFTER_EMPTYING));

/** Returns how many characters of ink were freed. */
export async function purgeInk(db: Database, now = Date.now()): Promise<number> {
  const sync = await db.local.get<{ account?: string | null; lastSyncedAt?: number | null }>('sync', 'state');
  if (sync?.account && now - (sync.lastSyncedAt ?? 0) > FRESH) return 0;
  const items = await db.items.list({ deleted: 'include' });
  const kept = new Set(items.filter((i) => !isOver(i, now)).flatMap((i) => [i.notebookId, `${i.id}-ink`]));
  const over = [...new Set(items.filter((i) => isOver(i, now)).flatMap((i) => [i.notebookId, `${i.id}-ink`]))].filter((id): id is string => !!id && !kept.has(id));
  let freed = 0;
  for (const notebookId of over) {
    for (const page of await db.inkPages.list({ where: { notebookId }, deleted: 'include' })) {
      // A page at a time, so that nothing else waits long.
      freed += await db.write(async (tx) => {
        let size = 0;
        const files = new Set<string>();
        for (const chunk of await tx.inkChunks.list({ where: { pageId: page.id }, deleted: 'include' })) {
          const parts = Object.entries(chunk).filter(([key, v]) => PART.test(key) && v) as [string, string][];
          if (!parts.length && !chunk.files.length) continue;
          for (const f of chunk.files) files.add(f);
          size += parts.reduce((n, [, v]) => n + v.length, 0);
          await tx.inkChunks.update(chunk.id, { ...Object.fromEntries(parts.map(([key]) => [key, ''])), files: [], ...(chunk.heard ? { heard: [] } : {}) } as Partial<InkChunk>);
        }
        if (!page.deletedAt && (page.typed || page.reading)) await tx.inkPages.update(page.id, { typed: '', reading: null });
        for (const id of files) if (!(await isShown(tx, id)) && (await tx.files.get(id))) await tx.files.remove(id);
        return size;
      });
    }
  }
  return freed;
}

/** Whether anything still shows a picture that was on the ink. */
async function isShown(tx: Pick<Database, 'items' | 'inkChunks' | 'notes' | 'cards'>, fileId: string): Promise<boolean> {
  if ((await tx.items.list({ where: { fileId } })).length || (await tx.inkChunks.list({ where: { files: fileId }, deleted: 'include' })).length) return true;
  if ((await tx.notes.list({ deleted: 'include' })).some((n) => n.body.includes(fileId))) return true;
  return (await tx.cards.list({ deleted: 'include' })).some((c) => c.front.includes(fileId) || c.back.includes(fileId));
}
