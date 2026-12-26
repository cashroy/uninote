import type { Format } from '../../viewer/format';
import { extract, failureOf } from './extract';
import type { TextUnit } from './store';

export interface ExtractRequest {
  blob: Blob;
  format: Format;
  from: number;
}
export type ExtractMessage =
  | { type: 'start'; unit: TextUnit; total: number }
  | { type: 'pages'; from: number; pages: string[] }
  | { type: 'end' }
  | { type: 'error'; state: 'locked' | 'failed'; message: string };

const post = (message: ExtractMessage) => postMessage(message);

onmessage = async ({ data }: MessageEvent<ExtractRequest>) => {
  try {
    await extract(data.blob, data.format, data.from, {
      start: (unit, total) => post({ type: 'start', unit, total }),
      pages: (from, pages) => post({ type: 'pages', from, pages }),
    });
    post({ type: 'end' });
  } catch (error) {
    post({ type: 'error', state: failureOf(error), message: String((error as Error)?.message ?? error) });
  }
};
