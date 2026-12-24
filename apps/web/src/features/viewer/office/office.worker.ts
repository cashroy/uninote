import type { Format } from '../format';
import { LockedError } from './package';
import type { SlideDeck } from './slides';
import type { Sheet } from './sheets';
import type { WordDocument } from './word';

export type OfficeModel = { word: WordDocument; slides: SlideDeck; sheet: Sheet[] };
export type OfficeFormat = keyof OfficeModel & Format;
export type OfficeReply = { model: OfficeModel[OfficeFormat] } | { problem: 'locked' | 'broken' };

// Files are taken apart here, away from the page, so that a bad one can be stopped.
onmessage = async ({ data }: MessageEvent<{ blob: Blob; format: OfficeFormat }>) => {
  try {
    const bytes = new Uint8Array(await data.blob.arrayBuffer());
    const model =
      data.format === 'word' ? (await import('./word')).readWord(bytes, { images: true })
      : data.format === 'slides' ? (await import('./slides')).readSlides(bytes, { images: true })
      : (await import('./sheets')).readSheets(bytes);
    postMessage({ model } satisfies OfficeReply);
  } catch (error) {
    console.warn(error);
    postMessage({ problem: error instanceof LockedError ? 'locked' : 'broken' } satisfies OfficeReply);
  }
};
