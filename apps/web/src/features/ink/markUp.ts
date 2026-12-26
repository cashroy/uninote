import { concatTransformationMatrix, degrees, drawObject, PDFDocument, type PDFPage, popGraphicsState, pushGraphicsState } from 'pdf-lib';

/**
 * Puts pages of ink onto a copy of a PDF. The words, pictures and links in it stay as they are, and the ink goes on top
 * as sharp curves. Uses pdf-lib (MIT), which only loads when a document is exported.
 */
export interface MarkUp {
  /** For each page of the finished file: a page of the original (from 1), a page of ink (from 0), or ink on an original. */
  original: number | null;
  ink: number | null;
  /** Further turned by the student. */
  turned: number;
  /** The size it is shown at, in points, before that. */
  width: number;
}

/** The original cannot be changed, for example because it is locked. The caller has another way. */
export class CannotMarkUp extends Error {}

/** From the ink's own page (up is up, as in any PDF) to where that is on an original page that may be cropped or turned. */
export function placeOn(box: { x: number; y: number; width: number; height: number }, turned: number, shownWidth: number): [number, number, number, number, number, number] {
  const across = turned % 180 ? box.height : box.width;
  // A page can say that its points are larger than usual.
  const k = across / shownWidth;
  const [x, y, x2, y2] = [box.x, box.y, box.x + box.width, box.y + box.height];
  switch (((turned % 360) + 360) % 360) {
    case 90: return [0, k, -k, 0, x2, y];
    case 180: return [-k, 0, 0, -k, x2, y2];
    case 270: return [0, -k, k, 0, x, y2];
    default: return [k, 0, 0, k, x, y];
  }
}

export async function markUp(original: Blob, ink: Blob, plan: readonly MarkUp[], title: string): Promise<Blob> {
  let doc: PDFDocument;
  try {
    doc = await PDFDocument.load(await original.arrayBuffer(), { updateMetadata: false });
  } catch (error) {
    throw new CannotMarkUp('This PDF could not be added to.', { cause: error });
  }
  const inks = await PDFDocument.load(await ink.arrayBuffer());
  const pages = doc.getPages();
  const on = plan.filter((p) => p.original && p.ink !== null);
  const stamps = await doc.embedPages(on.map((p) => inks.getPage(p.ink!)));
  for (const [i, p] of on.entries()) {
    const page = pages[p.original! - 1];
    if (!page) throw new CannotMarkUp('The pages do not match.');
    stamp(page, stamps[i]!, p.width);
  }
  for (const p of plan) if (p.original && p.turned) turn(pages[p.original - 1]!, p.turned);
  // The student's own pages, first to last, so that each lands at its place in the finished file.
  const own = plan.flatMap((p, at) => (p.original ? [] : [{ at, ink: p.ink! }]));
  const copies = await doc.copyPages(inks, own.map((o) => o.ink));
  for (const [i, o] of own.entries()) doc.insertPage(o.at, copies[i]!);
  if (title) doc.setTitle(title);
  return new Blob([(await doc.save()) as Uint8Array<ArrayBuffer>], { type: 'application/pdf' });
}

function stamp(page: PDFPage, ink: Awaited<ReturnType<PDFDocument['embedPages']>>[number], shownWidth: number) {
  const name = page.node.newXObject('UniNoteInk', ink.ref);
  // What a PDF reader shows is the crop box, as far as there is paper for it.
  const [crop, media] = [page.getCropBox(), page.getMediaBox()];
  const [x, y] = [Math.max(crop.x, media.x), Math.max(crop.y, media.y)];
  const box = { x, y, width: Math.min(crop.x + crop.width, media.x + media.width) - x, height: Math.min(crop.y + crop.height, media.y + media.height) - y };
  page.pushOperators(pushGraphicsState(), concatTransformationMatrix(...placeOn(box, page.getRotation().angle, shownWidth)), drawObject(name), popGraphicsState());
}
const turn = (page: PDFPage, by: number) => page.setRotation(degrees((page.getRotation().angle + by) % 360));
