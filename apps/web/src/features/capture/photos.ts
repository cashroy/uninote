import { AiError, MAX_IMAGE_BYTES, textSchema } from '@uninote/ai';
import type { Database, FileStore, Item } from '@uninote/core';
import { cleanMarkdown } from '../ask/clean';
import type { AiService } from '../ask/service';
import { problemWords } from '../ask/words';
import { keepPicture } from '../notes/pictures';
import { newNote, saveNote } from '../notes/save';

export interface Picture {
  fileId: string;
  /** Whether there are already words under it in the note. */
  typed: boolean;
}
export interface PictureItem {
  item: Item;
  noteId: string | null;
  pictures: Picture[];
}

const PICTURE = /!\[[^\]]*\]\(uninote:files\/([\w-]+)[^)]*\)/g;
const isImage = async (db: Database, id: string) => /^image\/(?!svg)/.test((await db.files.get(id))?.mime ?? '');

/** The photos in a note, or the one an item is. Null when there are none. */
export async function picturesOf(db: Database, item: Item): Promise<PictureItem | null> {
  if (item.fileId) return (await isImage(db, item.fileId)) ? { item, noteId: null, pictures: [{ fileId: item.fileId, typed: false }] } : null;
  const body = item.noteId ? ((await db.notes.get(item.noteId))?.body ?? '') : '';
  const found = [...body.matchAll(PICTURE)];
  const pictures: Picture[] = [];
  for (const [i, m] of found.entries()) {
    const after = body.slice(m.index + m[0].length, found[i + 1]?.index).trim();
    if (!pictures.some((p) => p.fileId === m[1]) && (await isImage(db, m[1]!))) pictures.push({ fileId: m[1]!, typed: !!after });
  }
  return pictures.length ? { item, noteId: item.noteId, pictures } : null;
}

const LABEL = '*Typed from photos by AI. Check it against the pictures.*';

/** Puts words under a picture. At the end when the picture has gone from the note since. */
export function putUnder(body: string, fileId: string, text: string): string {
  const labelled = body.includes(LABEL) ? body : `${LABEL}\n\n${body}`;
  const at = [...labelled.matchAll(PICTURE)].find((m) => m[1] === fileId);
  if (!at) return `${labelled.trimEnd()}\n\n${text}\n`;
  const end = at.index + at[0].length;
  return `${labelled.slice(0, end)}\n\n${text}\n\n${labelled.slice(end).trimStart()}`.trimEnd();
}

/** Keeps the photos just as they are, in a note of their own. This needs no AI and no connection. */
export async function keepPhotos(db: Database, files: FileStore, photos: readonly File[], place: { paperId: string; week: number | null; title: string }): Promise<string> {
  const addresses: string[] = [];
  for (const photo of photos) addresses.push(await keepPicture(files, photo));
  return newNote(db, { ...place, body: addresses.map((a, i) => `![Page ${i + 1}](${a})`).join('\n\n') });
}

/** The most a side needs for handwriting to be read. Larger only costs more. */
const SIDE = 1600;

/** A smaller copy to send. Drawing it again also leaves out where and when the photo was taken. */
export async function shrink(photo: Blob): Promise<Blob> {
  const picture = await createImageBitmap(photo, { imageOrientation: 'from-image' }).catch(() => null);
  if (!picture) throw new UnreadablePhoto();
  try {
    for (const [side, quality] of [[SIDE, 0.82], [SIDE, 0.6], [1100, 0.6]] as const) {
      const scale = Math.min(1, side / Math.max(picture.width, picture.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(picture.width * scale));
      canvas.height = Math.max(1, Math.round(picture.height * scale));
      const draw = canvas.getContext('2d')!;
      // See-through parts would turn black in a JPEG.
      draw.fillStyle = '#fff';
      draw.fillRect(0, 0, canvas.width, canvas.height);
      draw.drawImage(picture, 0, 0, canvas.width, canvas.height);
      const small = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
      if (small && small.size <= MAX_IMAGE_BYTES) return small;
    }
  } finally {
    picture.close();
  }
  throw new AiError('too-long');
}
export class UnreadablePhoto extends Error {}

/** Reads each photo and puts its words under it. What was read is saved as it goes, and a failure stops it there. */
export async function typeOut({ db, files, ai, noteId, pictures, signal, onProgress }: {
  db: Database;
  files: FileStore;
  ai: AiService;
  noteId: string;
  pictures: readonly string[];
  signal: AbortSignal;
  onProgress: (done: number) => void;
}): Promise<{ done: string[]; problem: string | null }> {
  const done: string[] = [];
  let problem: string | null = null;
  for (const fileId of pictures) {
    onProgress(done.length);
    try {
      signal.throwIfAborted();
      const file = await db.files.get(fileId);
      const photo = file && (await files.open(file));
      if (!photo) {
        problem = 'One of the pictures is not on this device yet.';
        continue;
      }
      const written = await ai.run({ task: 'read-handwriting', input: { request: '' }, images: [await shrink(photo)], schema: textSchema, signal });
      const { body } = cleanMarkdown(written);
      const text = /^\W*no writing\W*$/i.test(body) ? '*No writing found in this picture.*' : body;
      const note = await db.notes.get(noteId);
      if (!note) return { done, problem };
      await saveNote(db, { id: noteId, base: note.body, body: putUnder(note.body, fileId, text) });
      done.push(fileId);
    } catch (error) {
      if (signal.aborted) return { done, problem: 'Stopped.' };
      if (error instanceof UnreadablePhoto) {
        problem = 'This device cannot open one of the pictures. Try it on the device that took it, or save it as a JPEG.';
        continue;
      }
      // Whatever stopped this one would stop the next one too.
      return { done, problem: problemWords(error) };
    }
  }
  return { done, problem };
}
