import type { Context } from 'hono';
import type { App } from './env';

/** Reads a JSON body, and gives up as soon as it is too big, whatever its length was said to be. Undefined when it is not JSON. */
export async function readBody(c: Context<App>, max: number): Promise<unknown> {
  const reader = c.req.raw.body?.getReader();
  if (!reader) return undefined;
  const parts: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > max) {
      await reader.cancel();
      return 'too-long';
    }
    parts.push(value);
  }
  const all = new Uint8Array(size);
  let at = 0;
  for (const part of parts) {
    all.set(part, at);
    at += part.length;
  }
  try {
    return JSON.parse(new TextDecoder().decode(all));
  } catch {
    return undefined;
  }
}
