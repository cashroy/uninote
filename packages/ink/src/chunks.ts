import type { InkChunk } from '@uninote/core';
import { packPart, unpackPart } from './codec';
import type { ElementId } from './types';

export type PartKey = `p${number}`;
/** The fields of a stored chunk that ink cares about. */
export type ChunkData = Pick<InkChunk, 'id' | 'startedAt' | 'heard'> & { [part: PartKey]: string };

const PART = /^p\d+$/;
export const partKeys = (chunk: object): PartKey[] =>
  Object.keys(chunk).filter((k): k is PartKey => PART.test(k) && typeof (chunk as Record<string, unknown>)[k] === 'string');

export const countParts = (chunks: readonly object[]) => chunks.reduce((sum, c) => sum + partKeys(c).length, 0);

/**
 * Smaller versions of parts that hold mostly erased ink. What was erased stays listed for good, so a
 * device that has not heard yet can never bring it back, and it does not matter which device tidies.
 */
export function tidyParts(chunks: readonly ChunkData[], isGone: (id: ElementId) => boolean): { chunk: string; parts: Record<PartKey, string>; saved: number }[] {
  const out = [];
  for (const c of chunks) {
    const parts: Record<PartKey, string> = {};
    let saved = 0;
    for (const key of partKeys(c)) {
      const data = c[key]!;
      try {
        const part = unpackPart(data, c.id, c.startedAt);
        const add = part.add.filter((e) => !isGone(e.id));
        if (part.unknown || add.length > part.add.length / 2 || add.length === part.add.length) continue;
        const smaller = add.length || part.remove.length ? packPart({ add, remove: part.remove }, c.id, c.startedAt) : '';
        if (smaller.length >= data.length) continue;
        parts[key] = smaller;
        saved += data.length - smaller.length;
      } catch {
        // Not something this version can read. Leave it exactly as it is.
      }
    }
    if (saved) out.push({ chunk: c.id, parts, saved });
  }
  return out;
}
