import 'fake-indexeddb/auto';
import { AiError, type SpokenLine } from '@uninote/ai';
import { type Database, FileStore, indexedDbBackend, newId, openDatabase, type Recording } from '@uninote/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readItemText } from '../search/passages';
import { clockText, pageAt, placeWords, startOfPage } from '../search/place';
import { readMeta, readPages } from '../search/text/store';
import { placeLines, sendToGemini } from './gemini';
import { addRecording, makeRecording, prepareAudio } from './import';
import { AudioReader } from './media';
import { publishAll } from './publish';
import { pretendRecording } from './sample';
import { correct } from './transcript';

let db: Database;
let files: FileStore;
beforeEach(async () => {
  db = await openDatabase({ name: `use-${newId()}` });
  files = new FileStore(db, [indexedDbBackend(db)]);
});
afterEach(() => vi.restoreAllMocks());
const transcript = [{ start: 0, end: 5, text: 'A graph is a set of vertices.' }, { start: 250, end: 255, text: 'Edges join them.' }];
const about = { paperId: 'p', title: 'Graphs', week: 3, seconds: 300, recordedAt: 5 };

describe('places in a recording', () => {
  it('are two minutes long and written as a time', () => {
    expect([pageAt(0), pageAt(119.9), pageAt(120), startOfPage(43)]).toEqual([1, 1, 2, 5040]);
    expect(placeWords('time', 43)).toBe('from 1:24:00');
    expect(placeWords('slide', 4)).toBe('slide 4');
    expect(clockText(65)).toBe('1:05');
  });
});

describe('a transcript in search, Ask and Make', () => {
  it('is put where they look, follows corrections, and goes with the recording', async () => {
    const { file } = await files.add(new Blob(['x']), 'a.webm');
    const item = await addRecording(db, file, about);
    const id = item.recordingId!;
    expect(await readItemText(db, item.id)).toEqual({ state: 'empty', unit: 'time', pages: [] });
    await publishAll(db);
    expect(await readMeta(db, id)).toBeUndefined();

    await db.recordings.update(id, { transcript, transcriptId: 'one', transcriptState: 'done' });
    await publishAll(db);
    const meta = (await readMeta(db, id))!;
    expect(meta).toMatchObject({ state: 'done', unit: 'time', total: 3 });
    expect(await readPages(db, id, 3)).toEqual(['A graph is a set of vertices.', '', 'Edges join them.']);
    expect((await readItemText(db, item.id))!.pages[2]).toBe('Edges join them.');

    // Moving it does not make the index read it again. A correction does.
    await db.recordings.update(id, { title: 'Other' });
    await publishAll(db);
    expect((await readMeta(db, id))!.stamp).toBe(meta.stamp);
    const undo = await correct(db, (await db.recordings.get(id))!, 1, 'Edges connect them.');
    await publishAll(db);
    expect((await readPages(db, id, 3))[2]).toBe('Edges connect them.');
    await undo();
    await publishAll(db);
    expect((await readMeta(db, id))!.stamp).toBe(meta.stamp);

    await db.recordings.remove(id);
    await publishAll(db);
    expect(await readMeta(db, id)).toBeUndefined();
  });
});

describe('bringing in a file', () => {
  it('makes browser recordings playable from any point, and leaves others as they are', async () => {
    const raw = new File([await pretendRecording(30)], 'talk.webm', { type: 'audio/webm', lastModified: 77 });
    const ready = (await prepareAudio(raw))!;
    expect(ready.seconds).toBeCloseTo(30, 0);
    expect(ready.file).toMatchObject({ name: 'talk.webm', lastModified: 77 });
    expect(ready.file.size).not.toBe(raw.size);
    const other = new File([await pretendRecording(5, { container: 'mp4' })], 'talk.m4a', { type: 'audio/mp4' });
    expect((await prepareAudio(other))!.file).toBe(other);
    expect(await prepareAudio(new File(['not sound'], 'x.mp3'))).toBeNull();
  });
  it('turns a file into a recording, and back', async () => {
    const { file } = await files.add(new Blob(['x']), 'a.mp4');
    const item = await db.items.create({ paperId: 'p', type: 'file', kind: 'other', title: 'Film', fileId: file.id });
    const undo = await makeRecording(db, item, file, 12);
    const now = (await db.items.get(item.id))!;
    expect(now).toMatchObject({ type: 'recording', fileId: file.id });
    expect(await db.recordings.get(now.recordingId!)).toMatchObject({ durationSeconds: 12, transcriptState: 'waiting' });
    await undo();
    expect(await db.items.get(item.id)).toMatchObject({ type: 'file', recordingId: null });
    expect(await db.recordings.list()).toEqual([]);
  });
});

describe('a transcript from Gemini', () => {
  const seconds = 1500;
  const sent: number[] = [];
  let answer: (n: number) => Promise<SpokenLine[]>;
  let recording: Recording;
  let engine: 'gemini' | 'builtin';
  const cancel = vi.fn(async () => undefined);
  const send = () => sendToGemini({
    db, files, queue: { cancel }, words: (e) => (e instanceof AiError ? e.problem : 'other'),
    ai: { get: () => ({ engine }) as never, run: (async ({ audio }: { audio: Blob }) => {
      sent.push(audio.size);
      return answer(sent.length);
    }) as never },
    open: async () => ({ seconds, piece: async (from, to) => new Blob(['x'.repeat(to - from)]), close: () => undefined }),
  }, recording, 'en');
  beforeEach(async () => {
    sent.length = 0;
    engine = 'gemini';
    answer = async (n) => [{ at: 1, text: `Part ${n}.` }, { at: 9999, text: 'End.' }];
    const { file } = await files.add(new Blob([newId()]), 'a.webm');
    recording = (await db.recordings.get((await addRecording(db, file, { ...about, seconds })).recordingId!))!;
  });
  it('goes in parts of ten minutes, with times from the start of the lecture', async () => {
    await send();
    expect(sent).toEqual([600, 600, 300]);
    const done = (await db.recordings.get(recording.id))!;
    expect(done.transcriptState).toBe('done');
    expect(done.transcript.map((l) => l.start)).toEqual([1, 599.9, 601, 1199.9, 1201, 1499.9]);
    // This device was told not to make one too.
    expect(cancel).toHaveBeenCalledWith(recording.id);
  });
  it('carries on after a failure without sending the same part twice', async () => {
    answer = async (n) => {
      if (n === 2) throw new AiError('offline');
      return [{ at: 0, text: `Part ${n}.` }];
    };
    await send();
    expect((await db.recordings.get(recording.id))!.transcript).toEqual([]);
    await send();
    expect(sent).toEqual([600, 600, 600, 300]);
    expect((await db.recordings.get(recording.id))!.transcript.map((l) => l.text)).toEqual(['Part 1.', 'Part 3.', 'Part 4.']);
  });
  it('sends nothing when the built-in AI is chosen', async () => {
    engine = 'builtin';
    await send();
    expect(sent).toEqual([]);
  });
  it('cuts real sound into parts that Google takes', async () => {
    const reader = await AudioReader.open(new Blob([await pretendRecording(30)]));
    expect((await reader.piece(10, 20))!.type).toBe('audio/ogg');
    reader.close();
  });
  it('keeps lines in order inside their part', () => expect(placeLines([{ at: 0, text: 'a' }, { at: 4, text: 'b' }], 600, 610)).toEqual([{ start: 600, end: 604, text: 'a' }, { start: 604, end: 610, text: 'b' }]));
});
