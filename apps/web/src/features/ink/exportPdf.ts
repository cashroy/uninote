import type { Database, FileStore, InkPage } from '@uninote/core';
import { FONT, loadDoc, type PdfPicture, toPdf } from '@uninote/ink';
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

/** A PDF of these pages. Hidden layers stay out, and tape stays on. */
export async function exportPdf(db: Database, files: FileStore, pages: readonly InkPage[], title: string, o: {
  endless: boolean; hidden: readonly boolean[]; progress: (done: number) => void; signal: AbortSignal;
}): Promise<{ blob: Blob; missing: number }> {
  const missing = new Set<string>();
  const pictures = new Map<string, PdfPicture>();
  async function* each() {
    for (const page of pages) {
      const doc = await loadDoc(db, page.id);
      for (const e of doc.all()) {
        if (e.kind !== 'image' || pictures.has(e.file) || missing.has(e.file)) continue;
        const blob = await openPicture(db, files, e.file);
        const made = blob && (await pictureForPdf(blob));
        if (made) pictures.set(e.file, made);
        else missing.add(e.file);
      }
      const all = doc.extent();
      // PDF readers refuse pages over 200 inches.
      const height = o.endless && all ? Math.min(14_000, Math.max(page.height, all.y + all.height + 40)) : page.height;
      yield { page: { ...page, height }, elements: doc.all() };
      // Let the screen breathe between pages.
      await new Promise((done) => setTimeout(done));
    }
  }
  const blob = await toPdf(each(), { title, pictures, drawText, count: pages.length, progress: o.progress, hidden: o.hidden, signal: o.signal });
  return { blob, missing: missing.size };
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
