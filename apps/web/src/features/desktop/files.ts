import type { DesktopFile, DesktopFiles } from '@uninote/core';
import { extension } from '../viewer/format';

/** The types that matter once a file is kept: what the browser needs to show or play it. */
const TYPES: Record<string, string> = {
  pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', jfif: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif',
  bmp: 'image/bmp', svg: 'image/svg+xml', heic: 'image/heic', heif: 'image/heif', md: 'text/markdown', markdown: 'text/markdown', txt: 'text/plain', csv: 'text/csv',
  html: 'text/html', htm: 'text/html', json: 'application/json', zip: 'application/zip',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', doc: 'application/msword', ppt: 'application/vnd.ms-powerpoint', xls: 'application/vnd.ms-excel',
  mp3: 'audio/mpeg', m4a: 'audio/mp4', aac: 'audio/aac', wav: 'audio/wav', ogg: 'audio/ogg', oga: 'audio/ogg', opus: 'audio/ogg', flac: 'audio/flac',
  mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm',
};
export const typeOf = (name: string): string => TYPES[extension(name)] ?? '';

/** Copies a file from the main process, a piece at a time. Null when it is gone or changed while it was read. */
export async function readDesktopFile(files: Pick<DesktopFiles, 'read'>, file: DesktopFile, signal?: AbortSignal): Promise<File | null> {
  const parts: Blob[] = [];
  let at = 0;
  do {
    signal?.throwIfAborted();
    const bytes = await files.read(file.ref, at);
    if (!bytes || (!bytes.length && at < file.size)) return null;
    // As a blob at once, so that a long recording is not held in this page's memory.
    parts.push(new Blob([bytes as Uint8Array<ArrayBuffer>]));
    at += bytes.length;
  } while (at < file.size);
  return new File(parts, file.name, { type: typeOf(file.name), lastModified: file.modifiedAt });
}
