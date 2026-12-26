import { type Database, type FileRecord, type Item, type ItemKind, newId } from '@uninote/core';
import { addItem } from '../papers/items';
import { extension } from '../viewer/format';

/**
 * Audio that someone already has. `prepare` looks at the file, and turns the kind that browsers record, which cannot
 * be played from the middle, into one that can. Null when there is no sound in it that can be read.
 */
export async function prepareAudio(file: File): Promise<{ file: File; seconds: number } | null> {
  const { join, probe } = await import('./media');
  try {
    const { seconds, hasVideo } = await probe(file);
    if (!hasVideo && /^(webm|weba)$/.test(extension(file.name))) {
      const { blob } = await join([file]).catch(() => ({ blob: file as Blob }));
      return { file: new File([blob], file.name, { type: 'audio/webm', lastModified: file.lastModified }), seconds };
    }
    return { file, seconds };
  } catch {
    return null;
  }
}

/** Makes an item for a recording out of an audio file that is already kept. */
export async function addRecording(db: Database, record: FileRecord, about: Pick<Item, 'paperId' | 'title' | 'week'> & { kind?: ItemKind; seconds: number; recordedAt: number }): Promise<Item> {
  const { paperId, title, week, seconds, recordedAt, kind = 'lecture' } = about;
  const language = (await db.local.get<string>('transcribe', 'language')) ?? 'en';
  return db.write(async (tx) => {
    const recording = await tx.recordings.create({ id: newId(), paperId, title, fileId: record.id, recordedAt, durationSeconds: seconds, transcriptState: 'waiting', language });
    return addItem(tx, { paperId, type: 'recording', kind, title, week, recordingId: recording.id, fileId: record.id });
  });
}

/** Turns the item of an audio or video file into a recording, with a transcript to come. Returns a way back. */
export async function makeRecording(db: Database, item: Item, record: FileRecord, seconds: number): Promise<() => Promise<unknown>> {
  const language = (await db.local.get<string>('transcribe', 'language')) ?? 'en';
  const id = newId();
  await db.write(async (tx) => {
    await tx.recordings.create({ id, paperId: item.paperId, title: item.title, fileId: record.id, recordedAt: item.createdAt, durationSeconds: seconds, transcriptState: 'waiting', language });
    await tx.items.update(item.id, { type: 'recording', recordingId: id });
  });
  return () => db.write(async (tx) => {
    await tx.items.update(item.id, { type: 'file', recordingId: null });
    await tx.recordings.remove(id);
  });
}
