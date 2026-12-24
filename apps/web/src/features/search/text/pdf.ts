import type { ExtractSink } from './extract';

const BATCH = 8;

export async function extractPdf(blob: Blob, from: number, sink: ExtractSink): Promise<void> {
  // Already in a worker, so PDF.js runs its own half here instead of starting another one.
  const { WorkerMessageHandler } = await import('pdfjs-dist/legacy/build/pdf.worker.mjs');
  (globalThis as { pdfjsWorker?: unknown }).pdfjsWorker = { WorkerMessageHandler };
  const { openPdf } = await import('../../viewer/pdf/open');
  const { task, transport } = await openPdf(blob);
  try {
    const doc = await task.promise;
    sink.start('page', doc.numPages);
    let batch: string[] = [];
    let start = from;
    const send = () => {
      if (batch.length) sink.pages(start, batch);
      start += batch.length;
      batch = [];
    };
    for (let n = from + 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n);
      const { items } = await page.getTextContent();
      batch.push(tidy(items.map((i) => ('str' in i ? i.str + (i.hasEOL ? '\n' : '') : '')).join('')));
      page.cleanup();
      if (batch.length === BATCH) send();
    }
    send();
  } finally {
    transport.abort();
    await task.destroy();
  }
}

export function tidy(text: string): string {
  return text
    .split('\0').join('')
    .replace(/(\p{Ll})[-\u00ad]\n(\p{Ll})/gu, '$1$2')
    .replace(/[ \t\u00a0]+/g, ' ')
    .replace(/ ?\n ?/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
