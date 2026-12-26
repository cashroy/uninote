import type { InkPage } from '@uninote/core';
import { bounds, inkStamp, overlaps, type PageDoc, placeWords, writing } from '@uninote/ink';

type Page = Pick<InkPage, 'width' | 'height' | 'turned' | 'reading'>;

/**
 * Words read from the handwriting, to go into an exported PDF unseen, so that it can be searched. Only what the export
 * shows: nothing from under tape, and nothing at all when some of the writing is on a layer that is hidden, because
 * what was read does not say which layer it came from.
 */
export function exportWords(page: Page, doc: Pick<PageDoc, 'all'>, hidden: readonly boolean[]) {
  const text = page.reading?.text;
  const strokes = writing(doc);
  // Read before the last change to the ink: the words may be in the wrong places, or gone.
  if (!text || page.reading!.ink !== inkStamp(doc) || strokes.some((s) => hidden[s.layer])) return [];
  const tapes = doc.all().filter((e) => e.kind === 'tape' && !hidden[e.layer]).map(bounds);
  return placeWords(text, strokes, page).filter((w) => !tapes.some((t) => overlaps(t, w.box))).map(({ text, box }) => ({ text, box }));
}
