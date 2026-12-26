import type { Database, FileStore, Item } from '@uninote/core';
import { extension } from './format';

export function saveBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** Saves a copy with the name shown in the app. Gets the contents from Drive if they are only there. False when that did not work. */
export async function downloadItem(db: Database, files: FileStore, item: Item): Promise<boolean> {
  const safe = item.title.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'File';
  if (item.noteId) {
    const note = await db.notes.get(item.noteId);
    saveBlob(new Blob([note?.body ?? ''], { type: 'text/markdown' }), `${safe}.md`);
    return true;
  }
  const record = item.fileId ? await db.files.get(item.fileId) : undefined;
  const blob = record && (await files.open(record).catch(() => undefined));
  if (!blob) return false;
  const ending = extension(record.name);
  // Typed as plain bytes, so that no browser opens a web page someone uploaded.
  saveBlob(new Blob([blob], { type: 'application/octet-stream' }), ending && extension(safe) !== ending ? `${safe}.${ending}` : safe);
  return true;
}
