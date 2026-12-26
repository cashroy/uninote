import type { Database } from '@uninote/core';

/**
 * The words in each file, kept on this device in `db.local`, area `text`:
 *   `<file id>`        a TextMeta
 *   `<file id>/<n>`    the text of CHUNK pages, starting at page n * CHUNK
 * It can always be made again from the file, so it does not sync. The words of a recording are kept the same way,
 * under the id of the recording. `features/recorder` puts them there.
 */
/** `time` is two minutes of a recording. Write any of them with `placeWords` in `../place`. */
export type TextUnit = 'page' | 'slide' | 'sheet' | 'part' | 'time';

export type TextState =
  /** Not read yet, or part way through. */
  | 'waiting'
  | 'done'
  /** Read, but there are no words: a scan or a set of pictures. */
  | 'empty'
  /** A kind of file whose words cannot be read. */
  | 'unsupported'
  /** The contents are not on this device yet. */
  | 'missing'
  /** Needs a password. */
  | 'locked'
  | 'failed';

export interface TextMeta {
  state: Exclude<TextState, 'missing' | 'unsupported'>;
  unit: TextUnit;
  total: number;
  /** Pages saved so far, always whole chunks until the end. */
  done: number;
  /** Goes up when reading improves, so that files are read again. */
  version: number;
  /** Times it was started. A file that keeps crashing the reader is given up on. */
  attempts: number;
  /** For words that can change while the id stays the same: a transcript that was corrected. */
  stamp?: string;
}

export const TEXT_VERSION = 1;
export const CHUNK = 16;
const AREA = 'text';

export const readMeta = async (db: Database, fileId: string): Promise<TextMeta | undefined> => {
  const meta = await db.local.get<TextMeta>(AREA, fileId);
  return meta?.version === TEXT_VERSION ? meta : undefined;
};

export const writeMeta = (db: Database, fileId: string, meta: TextMeta) => db.local.set(AREA, fileId, meta);

/** Saves one chunk and how far it got together, so stopping at any moment is safe. */
export const writeChunk = (db: Database, fileId: string, chunk: number, pages: string[], meta: TextMeta) =>
  db.local.setMany([[AREA, `${fileId}/${chunk}`, pages], [AREA, fileId, meta]]);

export async function readPages(db: Database, fileId: string, total: number): Promise<string[]> {
  const keys = Array.from({ length: Math.ceil(total / CHUNK) }, (_, n) => `${fileId}/${n}`);
  return (await db.local.getMany<string[]>(AREA, keys)).flatMap((c) => c ?? []);
}

/** `page` counts from 1. */
export async function readPage(db: Database, fileId: string, page: number): Promise<string | undefined> {
  return (await db.local.get<string[]>(AREA, `${fileId}/${Math.floor((page - 1) / CHUNK)}`))?.[(page - 1) % CHUNK];
}

export async function dropText(db: Database, fileId: string): Promise<void> {
  const meta = await db.local.get<TextMeta>(AREA, fileId);
  if (!meta) return;
  const chunks = Array.from({ length: Math.ceil(meta.total / CHUNK) }, (_, n) => [AREA, `${fileId}/${n}`, undefined] as const);
  await db.local.setMany([...chunks, [AREA, fileId, undefined]]);
}

/** Tells every tab and worker on this device that a file's text changed. */
const CHANNEL = 'uninote-text';
export function announceText(fileId: string) {
  const channel = new BroadcastChannel(CHANNEL);
  channel.postMessage(fileId);
  channel.close();
}
export function onText(listener: (fileId: string) => void): () => void {
  const channel = new BroadcastChannel(CHANNEL);
  channel.onmessage = (e: MessageEvent<string>) => listener(e.data);
  return () => channel.close();
}
