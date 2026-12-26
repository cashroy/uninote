import { sizeOf } from './tasks';
import { readJson } from './text';
import { TASKS } from './tasks';
import { AiError, type GenerateRequest } from './types';

/** Sends one prompt and gives back the raw reply. `retry` says what was wrong with the last one. */
export type Send = (retry: string | undefined) => Promise<string>;

/** Checks the reply against its schema, and asks once more when it cannot be used. */
export async function checked<T>({ task, input, schema, signal }: GenerateRequest<T>, maxInput: number, send: Send): Promise<T> {
  const { output } = TASKS[task] ?? {};
  if (!output) throw new AiError('failed', `No prompt for ${task}`);
  if (sizeOf(input) > maxInput) throw new AiError('too-long');
  let wrong: string | undefined;
  for (let attempt = 0; attempt < 2; attempt++) {
    signal?.throwIfAborted();
    const reply = await send(wrong);
    try {
      return schema.parse(output === 'json' ? readJson(reply) : reply);
    } catch (error) {
      wrong = error instanceof Error ? error.message : 'it had the wrong shape';
    }
  }
  throw new AiError('bad-output', wrong);
}

export async function toBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let text = '';
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(text);
}

/** A failed `fetch` is a lost connection, unless the student stopped it. */
export function offline(error: unknown): never {
  if (error instanceof DOMException && error.name === 'AbortError') throw error;
  throw new AiError('offline');
}
