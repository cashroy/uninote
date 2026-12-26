import { type Change, type Hlc, isHlc, newId } from '@uninote/core';
import type { PartRef } from './parts';

/** Goes up only when an older app could not make sense of the file. New tables and fields do not need it. */
export const FORMAT = 1;

/** One of the files a device has written, and the last stamp in it. */
export interface Written {
  id: string;
  last: Hlc | null;
}

interface Header {
  format: number;
  writer: string;
  /** Database version of the app that wrote it. */
  schema: number;
  /** Position in the writer's own log that this reaches. */
  to: number;
  last: Hlc | null;
  /** Earlier files by the same writer, newest last. Shows where two copies of one device parted ways. */
  history: Written[];
}

export type LogFile = Header & { kind: 'log'; changes: Change[] };
/** Points to the parts that together hold everything. Sent only once every one of them is in Drive. */
export type Manifest = Header & { kind: 'snapshot'; parts: PartRef[]; /** Tables with something in them. */ tables: string[] };
export type RecordFile = LogFile | Manifest;

export const squeeze = (stream: ReadableStream<Uint8Array>, how: CompressionStream | DecompressionStream) =>
  new Response(stream.pipeThrough(how as unknown as ReadableWritablePair<Uint8Array, Uint8Array>)).blob();

/** Compressed, which also carries a checksum: a damaged file fails to open instead of being half read. */
export async function pack(text: string): Promise<Blob> {
  return squeeze(new Blob([text]).stream(), new CompressionStream('gzip'));
}

export class UnreadableFileError extends Error {
  constructor(why: string) {
    super(`A sync file could not be read: ${why}`);
    this.name = 'UnreadableFileError';
  }
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Checks the shape, so that one bad file cannot stop every other one from being merged. */
export async function unpack(blob: Blob): Promise<RecordFile> {
  let file: unknown;
  try {
    file = JSON.parse(await (await squeeze(blob.stream(), new DecompressionStream('gzip'))).text());
  } catch {
    throw new UnreadableFileError('damaged');
  }
  if (!isObject(file) || typeof file.format !== 'number' || typeof file.writer !== 'string' || typeof file.to !== 'number') {
    throw new UnreadableFileError('unexpected contents');
  }
  if (file.format > FORMAT) throw new UnreadableFileError('newer format');
  const history = (Array.isArray(file.history) ? file.history : []).filter((h): h is Written => isObject(h) && typeof h.id === 'string');
  const header = { ...file, history } as unknown as RecordFile;
  if (header.kind === 'log' && Array.isArray(header.changes)) {
    const good = (c: unknown) =>
      isObject(c) && typeof c.table === 'string' && typeof c.recordId === 'string' && isHlc(c.at) && isObject(c.fields) &&
      (c.seen === undefined || (isObject(c.seen) && Object.values(c.seen).every(isObject)));
    if (!header.changes.every(good)) throw new UnreadableFileError('unexpected changes');
    return header;
  }
  if (header.kind === 'snapshot' && Array.isArray(header.parts) && Array.isArray(header.tables)) {
    const good = (p: unknown) => isObject(p) && typeof p.id === 'string' && typeof p.hash === 'string' && typeof p.bytes === 'number';
    if (!header.parts.every(good)) throw new UnreadableFileError('unexpected parts');
    return header;
  }
  throw new UnreadableFileError('unexpected kind');
}

/** Marks an upload, so that after a lost answer we can tell our own file from someone else's with the same id. */
export const newNonce = () => newId(16);
