import type { Database, FileStore } from '@uninote/core';
import { addItem } from '../papers/items';
import { offsetsOf, placeMarks, secondsOf, type Session, SessionStore } from './sessions';

/**
 * Turns what was saved into a recording in its paper. Safe to repeat: a second go finds the recording that the first
 * one made. The pieces go last, so a full disk or a closed tab on the way loses nothing.
 *
 * Returns the id of the item, or null when there was no sound at all.
 */
export async function finishSession(db: Database, files: FileStore, session: Session): Promise<string | null> {
  const store = new SessionStore(db);
  const segments = await store.read(session);
  // Loaded when it is needed, as most visits never are.
  const { join, NoAudio } = await import('./media');
  if (!segments.some((b) => b.size)) {
    await dropSession(db, session);
    return null;
  }
  let whole: { blob: Blob; ending: string; seconds: number; offsets: number[] };
  try {
    whole = await join(segments);
  } catch (error) {
    if (error instanceof NoAudio && secondsOf(session) < 2) {
      await dropSession(db, session);
      return null;
    }
    // Better a file that a player finds awkward than no file. The longest part, if they cannot share one.
    console.warn('The recording could not be tidied up, so it is kept as it came.', error);
    const best = segments.reduce((a, b, i) => (b.size > segments[a]!.size ? i : a), 0);
    const blob = segments[best]!;
    if (segments.filter((b) => b.size).length > 1) return finishApart(db, files, session, segments);
    whole = { blob, ending: /mp4/.test(blob.type) ? 'm4a' : 'webm', seconds: secondsOf(session), offsets: offsetsOf(session) };
  }
  await keep(db, files, session, whole, session.segments.map((_, i) => i));
  await store.remove(session);
  return session.itemId;
}

type Whole = { blob: Blob; ending: string; seconds: number; offsets: number[] };

/** Parts that were recorded in different ways, such as with another microphone, become a recording each. */
async function finishApart(db: Database, files: FileStore, session: Session, segments: readonly Blob[]): Promise<string | null> {
  const { join } = await import('./media');
  let first: string | null = null;
  for (const [i, blob] of segments.entries()) {
    if (!blob.size) continue;
    const seconds = session.segments[i]!.seconds;
    const whole = await join([blob]).catch(() => ({ blob, ending: /mp4/.test(blob.type) ? 'm4a' : 'webm', seconds, offsets: [0] }));
    const own: Session = {
      ...session, segments: [session.segments[i]!], marks: session.marks.filter((m) => m.segment === i).map((m) => ({ ...m, segment: 0 })),
      // The first keeps the ids, which the notes point at. The others are made from it, so that a repeat makes the same ones.
      ...(first ? { id: `${session.id}-${i}`, itemId: `${session.itemId}-${i}`, title: `${session.title}, part ${i + 1}` } : {}),
    };
    await keep(db, files, own, whole, [i]);
    first ??= own.itemId;
  }
  await new SessionStore(db).remove(session);
  return first;
}

async function keep(db: Database, files: FileStore, session: Session, whole: Whole, segments: readonly number[]) {
  const { id, itemId, paperId, week, title, startedAt, kind = 'lecture' } = session;
  const { file } = await files.add(whole.blob, `${title.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'Recording'}.${whole.ending}`);
  const language = (await db.local.get<string>('transcribe', 'language')) ?? 'en';
  // For anything tied to a moment while it was being made, such as ink. An empty piece has no length.
  const parts = segments.map((segment, i) => {
    const at = whole.offsets[i] ?? 0;
    return { segment, at, seconds: Math.max(0, (whole.offsets[i + 1] ?? whole.seconds) - at) };
  });
  await db.write(async (tx) => {
    if (!(await tx.recordings.get(id, { deleted: 'include' }))) {
      await tx.recordings.create({
        id, paperId, title, fileId: file.id, recordedAt: startedAt, durationSeconds: Math.round(whole.seconds * 10) / 10,
        marks: placeMarks(session, whole.offsets), parts, transcriptState: 'waiting', language,
      });
    }
    if (!(await tx.items.get(itemId, { deleted: 'include' }))) {
      await addItem(tx, { id: itemId, paperId, type: 'recording', kind, title, week, recordingId: id, fileId: file.id });
    }
  });
}

/** Throws a recording away for good. Notes written during it stay in the paper. */
export async function dropSession(db: Database, session: Session): Promise<void> {
  await db.write(async (tx) => {
    for (const note of await tx.notes.list({ where: { itemId: session.itemId } })) await tx.notes.update(note.id, { itemId: null });
  });
  await new SessionStore(db).remove(session);
}
