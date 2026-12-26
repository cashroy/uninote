import type { PDFPageProxy } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { dropCanvas, makeCanvas } from '@uninote/ink';
import { openPdf } from '../pdf/open';
import { type AskPassword, type DocumentPages, LockedDocument } from './types';

/** Pages whose drawing instructions are kept, so that zooming does not read them again. */
const KEEP = 4;
const later = (ms: number) => new Promise((done) => setTimeout(done, ms));

export async function openPdfPages(blob: Blob, ask: AskPassword): Promise<DocumentPages> {
  const worker = new Worker(new URL('../pdf/pdf.worker.ts', import.meta.url), { type: 'module' });
  let close = () => worker.terminate();
  try {
    const { task, transport } = await openPdf(blob, worker);
    close = () => {
      transport.abort();
      void task.destroy().catch(() => undefined).then(() => worker.terminate());
    };
    let gaveUp = false;
    task.onPassword = (reply: (password: string) => void, reason: number) => {
      void ask(reason === 2).then((password) => {
        if (password !== null) return reply(password);
        gaveUp = true;
        void task.destroy();
      });
    };
    const doc = await task.promise.catch((error) => {
      throw gaveUp ? new LockedDocument() : error;
    });
    const sizes: { width: number; height: number }[] = [];
    // A few at a time: a book has hundreds.
    for (let n = 1; n <= doc.numPages; n += 32) {
      const some = await Promise.all(Array.from({ length: Math.min(32, doc.numPages - n + 1) }, (_, i) => doc.getPage(n + i)));
      for (const page of some) {
        const { width, height } = page.getViewport({ scale: 1 });
        sizes.push({ width, height });
      }
    }
    const recent: PDFPageProxy[] = [];
    return {
      unit: 'page', sizes, close,
      async picture(n, area, scale, { signal, hold } = {}) {
        const page = await doc.getPage(n);
        if (signal?.aborted) return null;
        const canvas = makeCanvas(area.width * scale, area.height * scale);
        const viewport = page.getViewport({ scale, offsetX: -area.x * scale, offsetY: -area.y * scale });
        const work = page.render({ canvas, viewport, annotationMode: 1 });
        // It draws for a few milliseconds at a time, and asks before going on.
        work.onContinue = (go: () => void) => {
          const step = () => (hold?.() && !signal?.aborted ? void setTimeout(step, 60) : go());
          step();
        };
        const stop = () => work.cancel();
        signal?.addEventListener('abort', stop, { once: true });
        try {
          await work.promise;
        } catch (error) {
          dropCanvas(canvas);
          if (signal?.aborted) return null;
          throw error;
        } finally {
          signal?.removeEventListener('abort', stop);
          const at = recent.indexOf(page);
          if (at >= 0) recent.splice(at, 1);
          recent.push(page);
          // Refused while another picture of it is being made, and tried again when it comes round next.
          while (recent.length > KEEP) recent.shift()!.cleanup();
        }
        while (hold?.() && !signal?.aborted) await later(30);
        return canvas;
      },
    };
  } catch (error) {
    close();
    throw error;
  }
}
