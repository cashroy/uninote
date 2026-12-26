import type { Format } from '../../viewer/format';
import { LockedError } from '../../viewer/office/package';
import type { TextUnit } from './store';
import { decodeText, notebookToMarkdown, plainText, splitText } from './split';

export interface ExtractSink {
  start(unit: TextUnit, total: number): void;
  /** `from` counts pages from 0. */
  pages(from: number, pages: string[]): void;
}

const MAX_SHEET = 200_000;
const MAX_TEXT = 50e6;

/** Reads the words out of a file. Runs in a worker: `from` is how many pages are already done. */
export async function extract(blob: Blob, format: Format, from: number, sink: ExtractSink): Promise<void> {
  if (format === 'pdf') return (await import('./pdf')).extractPdf(blob, from, sink);
  const all = (unit: TextUnit, pages: string[]) => {
    sink.start(unit, pages.length);
    sink.pages(0, pages);
  };
  if (format === 'word' || format === 'slides' || format === 'sheet') {
    const bytes = new Uint8Array(await blob.arrayBuffer());
    if (format === 'word') {
      const { blockText, readWord } = await import('../../viewer/office/word');
      const doc = readWord(bytes, { images: false });
      all(doc.unit, doc.pages.map((p) => p.map(blockText).join('\n')));
    } else if (format === 'slides') {
      const { readSlides, slideText } = await import('../../viewer/office/slides');
      all('slide', readSlides(bytes, { images: false }).slides.map(slideText));
    } else {
      const { readSheets, sheetText } = await import('../../viewer/office/sheets');
      all('sheet', readSheets(bytes).map((s) => sheetText(s).slice(0, MAX_SHEET)));
    }
    return;
  }
  let text = decodeText(new Uint8Array(await blob.slice(0, MAX_TEXT).arrayBuffer()));
  if (format === 'notebook') text = notebookToMarkdown(text);
  const parts = splitText(text);
  all('part', format === 'markdown' || format === 'notebook' ? parts.map(plainText) : parts);
}

export function failureOf(error: unknown): 'locked' | 'failed' {
  return error instanceof LockedError || (error as Error)?.name === 'PasswordException' ? 'locked' : 'failed';
}
