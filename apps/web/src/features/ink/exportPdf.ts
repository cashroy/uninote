import type { Database, FileStore, InkPage } from '@uninote/core';
import { dropCanvas, FONT, loadDoc, type PdfPicture, toPdf } from '@uninote/ink';
import type { Written } from './document';
import { exportWords } from './exportWords';
import type { MarkUp } from './markUp';
import { openPicture, pictureForPdf } from './pictures';

/** Letters that a PDF's own font does not have, such as Greek, drawn with the ones this device has. */
function drawText(text: string, size: number, colour: string): PdfPicture | null {
  const scale = 4;
  const canvas = new OffscreenCanvas(1, 1);
  const font = `${size * scale}px ${FONT}`;
  let ctx = canvas.getContext('2d')!;
  ctx.font = font;
  canvas.width = Math.min(4000, Math.max(1, Math.ceil(ctx.measureText(text).width)));
  canvas.height = Math.ceil(size * scale * 1.35);
  ctx = canvas.getContext('2d')!;
  ctx.font = font;
  ctx.fillStyle = colour;
  ctx.fillText(text, 0, size * scale * 1.02);
  return { width: canvas.width, height: canvas.height, rgba: ctx.getImageData(0, 0, canvas.width, canvas.height).data };
}

interface ExportOptions {
  endless: boolean;
  hidden: readonly boolean[];
  progress: (done: number) => void;
  signal: AbortSignal;
}
export interface Exported {
  blob: Blob;
  /** Pictures that are not on this device. */
  missing: number;
  /** The document's pages went in as pictures, so its words cannot be selected. */
  flat?: boolean;
}

/** Collects the pictures that pages need, each once. */
class Shelf {
  readonly missing = new Set<string>();
  readonly pictures = new Map<string, PdfPicture>();
  private readonly db: Database;
  private readonly files: FileStore;
  constructor(db: Database, files: FileStore) {
    this.db = db;
    this.files = files;
  }
  async doc(pageId: string) {
    const doc = await loadDoc(this.db, pageId);
    for (const e of doc.all()) {
      if (e.kind !== 'image' || this.pictures.has(e.file) || this.missing.has(e.file)) continue;
      const blob = await openPicture(this.db, this.files, e.file);
      const made = blob && (await pictureForPdf(blob));
      if (made) this.pictures.set(e.file, made);
      else this.missing.add(e.file);
    }
    return doc;
  }
}
/** Let the screen breathe between pages. */
const breathe = () => new Promise((done) => setTimeout(done));

/** A PDF of these pages. Hidden layers stay out, and tape stays on. */
export async function exportPdf(db: Database, files: FileStore, pages: readonly InkPage[], title: string, o: ExportOptions): Promise<Exported> {
  const shelf = new Shelf(db, files);
  async function* each() {
    for (const page of pages) {
      const doc = await shelf.doc(page.id);
      const all = doc.extent();
      // PDF readers refuse pages over 200 inches.
      const height = o.endless && all ? Math.min(14_000, Math.max(page.height, all.y + all.height + 40)) : page.height;
      yield { page: { ...page, height }, elements: doc.all(), words: exportWords(page, doc, o.hidden) };
      await breathe();
    }
  }
  const blob = await toPdf(each(), { title, pictures: shelf.pictures, drawText, count: pages.length, progress: o.progress, hidden: o.hidden, signal: o.signal });
  return { blob, missing: shelf.missing.size };
}

/** Above this many bytes, adding to the original takes more memory than a tablet gives. */
const LARGEST = 150e6;

/** A copy of a document with the writing in it, and the student's own pages where they put them. The original stays as it is. */
export async function exportDocument(db: Database, files: FileStore, doc: Written, pages: readonly InkPage[], title: string, o: ExportOptions): Promise<Exported> {
  const shelf = new Shelf(db, files);
  if (doc.pdf && doc.blob.size < LARGEST) {
    const { CannotMarkUp, markUp } = await import('./markUp');
    const plan: MarkUp[] = [];
    let inks = 0;
    async function* each() {
      for (const [i, page] of pages.entries()) {
        const own = !doc.under.has(page.id);
        const { size, all, words } = await shelf.doc(page.id).then((d) => ({ size: d.size, all: d.all(), words: exportWords(page, d, o.hidden) }));
        plan.push({ original: own ? null : page.docPage, ink: own || size ? inks++ : null, turned: page.turned, width: page.width });
        o.progress((i / pages.length) * 0.9);
        o.signal.throwIfAborted();
        if (own) yield { page, elements: all, words };
        // Turning is done to the original, and the ink turns with it.
        else if (size) yield { page: { ...page, turned: 0 as const }, elements: all, clear: true, words };
        if (i % 8 === 7) await breathe();
      }
    }
    const ink = await toPdf(each(), { title, pictures: shelf.pictures, drawText, hidden: o.hidden, signal: o.signal });
    o.signal.throwIfAborted();
    try {
      return { blob: await markUp(doc.blob, ink, plan, title), missing: shelf.missing.size };
    } catch (error) {
      if (!(error instanceof CannotMarkUp)) throw error;
      console.warn('Its pages go in as pictures instead.', error);
    }
  }
  async function* flat() {
    for (const page of pages) {
      const { width, height } = page;
      // About 150 dots to the inch.
      const image = await doc.picture(page, { x: 0, y: 0, width, height }, Math.min(2.1, Math.sqrt(5e6 / (width * height))), { signal: o.signal });
      const inked = await shelf.doc(page.id);
      yield { page, elements: inked.all(), words: exportWords(page, inked, o.hidden), ...(image ? { under: await jpeg(image) } : {}) };
      await breathe();
    }
  }
  const blob = await toPdf(flat(), { title, pictures: shelf.pictures, drawText, count: pages.length, progress: o.progress, hidden: o.hidden, signal: o.signal });
  return { blob, missing: shelf.missing.size, flat: true };
}

async function jpeg(canvas: HTMLCanvasElement): Promise<PdfPicture> {
  const { width, height } = canvas;
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/jpeg', 0.88));
  dropCanvas(canvas);
  if (!blob) throw new Error('A page could not be turned into a picture.');
  return { width, height, jpeg: new Uint8Array(await blob.arrayBuffer()) };
}

/** Hand a file to the student: the share sheet where downloads are awkward, otherwise a download. */
export async function giveFile(blob: Blob, name: string): Promise<void> {
  const file = new File([blob], name, { type: blob.type });
  if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) {
    try {
      return await navigator.share({ files: [file] });
    } catch (error) {
      if ((error as Error).name === 'AbortError') return;
    }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
export const fileName = (title: string) => `${title.replace(/[\\/:*?"<>|\p{Cc}]+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 100) || 'Handwriting'}.pdf`;
