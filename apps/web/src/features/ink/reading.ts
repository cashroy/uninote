import { AiError, textSchema } from '@uninote/ai';
import type { Database, InkPage } from '@uninote/core';
import { bands, bounds, grow, inkStamp, loadDoc, type Rect, renderRegion, type Stroke, unionAll, upright, writing } from '@uninote/ink';
import { cleanMarkdown } from '../ask/clean';
import type { AiService } from '../ask/service';
import { shrink } from '../capture/photos';

/**
 * Reading handwriting. A page at a time goes to whichever AI the student uses, as a picture of the ink and nothing else:
 * not the document under it, not a name, not the page's pictures. What comes back is kept next to the ink, with a stamp of
 * the ink that was read, so a page is only sent again once something on it has been written or erased.
 */

type Page = Pick<InkPage, 'id' | 'width' | 'height' | 'turned' | 'reading'>;

/** Taller writing than this, in points, goes in pieces. Small letters could not be made out in one picture. */
const TALL = 1100;
/** Fewer strokes than this may well be a stray mark. Asking for a page still reads it. */
const WORTH = 4;

/** Whether there is writing on the page that has not been read. */
export async function look(db: Database, page: Page): Promise<{ stamp: string; strokes: Stroke[]; unread: 'new' | 'changed' | null }> {
  const doc = await loadDoc(db, page.id);
  const strokes = writing(doc);
  const stamp = inkStamp(doc);
  return { stamp, strokes, unread: !stamp || page.reading?.ink === stamp ? null : page.reading ? 'changed' : 'new' };
}
export const worthReading = (strokes: readonly Stroke[]) => strokes.length >= WORTH;

/** A picture of some strokes in plain black on white. Pale ink on dark paper would not be seen otherwise. */
async function picture(strokes: readonly Stroke[]): Promise<Blob> {
  const area = grow(unionAll(strokes.map(bounds)) as Rect, 14);
  const dark = strokes.map((s) => ({ ...s, style: { ...s.style, colour: '#000000' } }));
  const scale = Math.min(3, 1600 / Math.max(area.width, area.height));
  const canvas = renderRegion(dark, { template: 'blank', colour: 'white', width: area.width, height: area.height }, area, scale);
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done));
  canvas.width = canvas.height = 0;
  if (!blob) throw new AiError('failed', 'The writing could not be drawn');
  return shrink(blob);
}

/** The words in some strokes, as Markdown. Empty when there are none. */
export async function readStrokes(ai: AiService, strokes: readonly Stroke[], page: Page, signal: AbortSignal): Promise<string> {
  const parts: string[] = [];
  for (const band of bands(upright(strokes, page), TALL)) {
    signal.throwIfAborted();
    const written = await ai.run({ task: 'read-handwriting', input: { request: '' }, images: [await picture(band)], schema: textSchema, signal });
    signal.throwIfAborted();
    const { body } = cleanMarkdown(written);
    if (!/^\W*no writing\W*$/i.test(body)) parts.push(body.trim().replaceAll('\\[?\\]', '[?]'));
  }
  return parts.filter(Boolean).join('\n\n');
}

/** Reads a page and keeps the words with it. Does nothing when this very ink has been read. */
export async function readPage(db: Database, ai: AiService, page: Page, signal: AbortSignal): Promise<void> {
  const { stamp, strokes, unread } = await look(db, page);
  if (!unread) return;
  const text = await readStrokes(ai, strokes, page, signal);
  // Corrections made meanwhile, here or on another device, are worth more than this.
  await db.write(async (tx) => {
    const now = await tx.inkPages.get(page.id);
    if (now && (now.reading?.at ?? 0) === (page.reading?.at ?? 0)) await tx.inkPages.update(page.id, { reading: { text, ink: stamp, at: Date.now() } });
  });
}

/** Keeps the student's own version of what a page says. */
export const correct = (db: Database, page: Page, text: string) =>
  db.inkPages.update(page.id, { reading: { text, ink: page.reading?.ink ?? '', at: Date.now(), edited: true } });
