import { formatOf } from '../format';
import type { AskPassword, DocumentPages } from './types';

export { type AskPassword, type DocumentPages, LockedDocument } from './types';

/** What can be written on. */
export const canWriteOn = (file: Parameters<typeof formatOf>[0]) => ['pdf', 'slides'].includes(formatOf(file));

/** Opens a PDF or slide show as pictures of its pages. Each kind loads its own code. */
export async function openPages(blob: Blob, file: Parameters<typeof formatOf>[0], ask: AskPassword): Promise<DocumentPages> {
  if (formatOf(file) === 'slides') return (await import('./slidePages')).openSlidePages(blob);
  return (await import('./pdfPages')).openPdfPages(blob, ask);
}
