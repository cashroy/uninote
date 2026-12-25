import 'fake-indexeddb/auto';
import { type Database, FileStore, indexedDbBackend, newId, openDatabase } from '@uninote/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { finishSession } from './finish';
import { AudioReader, BlobWriter, join, NoAudio, probe } from './media';
import { locate } from './moments';
import { recordingNow } from './now';
import { pretendRecording } from './sample';
import { RecorderService } from './service';
import { bytesOf, placeMarks, type Session, SessionStore } from './sessions';

const blob = (bytes: Uint8Array<ArrayBuffer>, type = 'audio/webm') => new Blob([bytes], { type });
const hush = () => vi.spyOn(console, 'warn').mockImplementation(() => undefined);
afterEach(() => vi.restoreAllMocks());

describe('joining what a recorder wrote', () => {
  it('makes one file that knows its length and can be read from any point', async () => {
    const made = await join([blob(await pretendRecording(30))]);
    expect(made).toMatchObject({ ending: 'webm', offsets: [0] });
    expect(made.seconds).toBeCloseTo(30, 1);
    expect(await probe(made.blob)).toMatchObject({ hasVideo: false });
    const reader = await AudioReader.open(made.blob);
    expect(reader.seconds).toBeCloseTo(30, 1);
    // The middle second, on its own.
    const piece = (await reader.piece(14, 15))!;
    expect((await probe(piece)).seconds).toBeCloseTo(1, 1);
    expect(piece.type).toBe('audio/ogg');
    reader.close();
  });
  it('puts parts one after the other and says where each begins', async () => {
    const parts = await Promise.all([10, 5, 7].map(async (s) => blob(await pretendRecording(s))));
    const made = await join(parts);
    expect(made.seconds).toBeCloseTo(22, 1);
    expect(made.offsets.map((o) => Math.round(o))).toEqual([0, 10, 15]);
  });
  it('uses a part that breaks off in the middle up to there', async () => {
    hush();
    const whole = await pretendRecording(20);
    const made = await join([blob(whole.slice(0, Math.floor(whole.length * 0.6))), blob(await pretendRecording(4))]);
    expect(made.seconds).toBeGreaterThan(12);
    expect(made.seconds).toBeLessThan(18);
    expect(made.offsets[1]).toBeCloseTo(made.seconds - 4, 1);
  });
  it('also joins MP4, as Safari writes it', async () => {
    const parts = await Promise.all([3, 4].map(async (s) => blob(await pretendRecording(s, { container: 'mp4' }), 'audio/mp4')));
    expect((await join(parts)).seconds).toBeCloseTo(7, 1);
  });
  it('says so when there is no sound', async () => {
    await expect(join([blob(new Uint8Array([1, 2, 3]))])).rejects.toBeInstanceOf(NoAudio);
    await expect(probe(new Blob(['hello']))).rejects.toBeInstanceOf(NoAudio);
  });
  it('writes over earlier bytes without losing what is around them', async () => {
    const w = new BlobWriter();
    w.write(0, new Uint8Array([1, 2, 3, 4]));
    w.write(4, new Uint8Array([5, 6]));
    w.write(1, new Uint8Array([9, 9]));
    w.write(3, new Uint8Array([8, 8]));
    expect([...new Uint8Array(await w.toBlob('').arrayBuffer())]).toEqual([1, 9, 9, 8, 8, 6]);
  });
});

let db: Database;
let files: FileStore;
let paperId: string;
beforeEach(async () => {
  db = await openDatabase({ name: `rec-${newId()}` });
  files = new FileStore(db, [indexedDbBackend(db)]);
  paperId = (await db.papers.create({ name: 'CS101', colour: 'blue' } as never)).id;
});

const session = (patch: Partial<Session> = {}): Session => ({ id: newId(), itemId: newId(), paperId, week: 3, title: 'Lecture', startedAt: 1000, segments: [], marks: [], ...patch });

/** Saves a file in pieces, the way the recorder does. */
async function savePieces(store: SessionStore, s: Session, parts: Uint8Array<ArrayBuffer>[], size = 500, seconds = 10): Promise<Session> {
  let now = s;
  for (const [segment, part] of parts.entries()) {
    now = { ...now, segments: [...now.segments, { mime: 'audio/webm', pieces: 0, bytes: 0, seconds }] };
    for (let at = 0, piece = 0; at < part.length; at += size, piece++) {
      const bytes = part.slice(at, at + size);
      now = { ...now, segments: now.segments.map((x, i) => (i === segment ? { ...x, pieces: piece + 1, bytes: x.bytes + bytes.length } : x)) };
      await store.addPieces(now, [{ segment, piece, bytes: bytes.buffer }]);
    }
  }
  return now;
}

describe('finishing and recovering', () => {
  it('turns the pieces into a recording in its paper, then lets go of them', async () => {
    const store = new SessionStore(db);
    const s = await savePieces(store, session({ marks: [{ segment: 1, seconds: 2, label: 'Exam' }, { segment: 0, seconds: 4, label: '' }] }), [await pretendRecording(10), await pretendRecording(5)]);
    const itemId = await finishSession(db, files, s);
    const item = (await db.items.get(itemId!))!;
    const recording = (await db.recordings.get(item.recordingId!))!;
    expect(item).toMatchObject({ id: s.itemId, paperId, week: 3, type: 'recording', kind: 'lecture', title: 'Lecture', fileId: recording.fileId });
    expect(recording).toMatchObject({ id: s.id, transcriptState: 'waiting', recordedAt: 1000 });
    expect(recording.durationSeconds).toBeCloseTo(15, 0);
    expect(recording.marks.map((m) => [Math.round(m.at), m.label])).toEqual([[4, ''], [12, 'Exam']]);
    expect(await files.read((await db.files.get(recording.fileId!))!)).toBeInstanceOf(Blob);
    expect(await store.list()).toEqual([]);
    expect(await db.local.entries('recording-pieces')).toEqual([]);
  });
  it('makes one recording even when it is finished twice', async () => {
    const store = new SessionStore(db);
    const s = await savePieces(store, session(), [await pretendRecording(5)]);
    const remove = vi.spyOn(SessionStore.prototype, 'remove').mockRejectedValueOnce(new Error('the tab was closed'));
    await expect(finishSession(db, files, s)).rejects.toThrow();
    remove.mockRestore();
    await finishSession(db, files, (await store.list())[0]!);
    expect(await db.recordings.list()).toHaveLength(1);
    expect(await db.items.list()).toHaveLength(1);
  });
  it('keeps every piece when the finished file does not fit', async () => {
    const store = new SessionStore(db);
    const s = await savePieces(store, session(), [await pretendRecording(5)]);
    vi.spyOn(files, 'add').mockRejectedValueOnce(new DOMException('full', 'QuotaExceededError'));
    await expect(finishSession(db, files, s)).rejects.toThrow('full');
    expect(bytesOf((await store.list())[0]!)).toBe(bytesOf(s));
    expect(await finishSession(db, files, s)).toBe(s.itemId);
  });
  it('leaves nothing behind when there was no sound, but keeps the notes', async () => {
    const s = session();
    await new SessionStore(db).save(s);
    const note = await db.notes.create({ title: 'Mine', body: 'x', paperId, itemId: s.itemId });
    expect(await finishSession(db, files, s)).toBeNull();
    expect(await db.recordings.list()).toEqual([]);
    expect((await db.notes.get(note.id))!.itemId).toBeNull();
  });
  it('manages three hours in many small pieces', async () => {
    const store = new SessionStore(db);
    // 2700 pieces of 24 KB, as four seconds of speech are.
    const whole = await pretendRecording(3 * 3600, { packet: 0.06, filler: 357 });
    expect(whole.length).toBeGreaterThan(60e6);
    let s = session();
    const size = Math.ceil(whole.length / 2700);
    s = { ...s, segments: [{ mime: 'audio/webm', pieces: 2700, bytes: whole.length, seconds: 10800 }] };
    for (let from = 0; from < 2700; from += 100) {
      await store.addPieces(s, Array.from({ length: 100 }, (_, i) => ({ segment: 0, piece: from + i, bytes: whole.slice((from + i) * size, (from + i + 1) * size).buffer })));
    }
    await finishSession(db, files, s);
    expect((await db.recordings.get(s.id))!.durationSeconds).toBeCloseTo(10800, 0);
  }, 60_000);
  it('finds a moment again after a crash, and in pieces that could not be joined', async () => {
    const store = new SessionStore(db);
    const s = await savePieces(store, session(), [await pretendRecording(10), await pretendRecording(5)]);
    await finishSession(db, files, s);
    const made = (await db.recordings.get(s.id))!;
    const get = (id: string) => (id === made.id ? made : undefined);
    expect(locate({ recordingId: s.id, segment: 0, seconds: 4 }, get)!.at).toBeCloseTo(4, 1);
    expect(locate({ recordingId: s.id, segment: 1, seconds: 2 }, get)!.at).toBeCloseTo(12, 0);
    // Written in the seconds that a crash lost: the end of that piece, not the middle of the next.
    expect(locate({ recordingId: s.id, segment: 0, seconds: 13 }, get)!.at).toBeCloseTo(10, 0);
    expect(locate({ recordingId: s.id, segment: 7, seconds: 1 }, get)).toBeNull();
    expect(locate({ recordingId: 'other', segment: 0, seconds: 1 }, get)).toBeNull();
    // Pieces as recordings of their own, and one from before parts were kept.
    const apart = { ...made, id: `${s.id}-1`, parts: [{ segment: 1, at: 0, seconds: 5 }], durationSeconds: 5 };
    const first = { ...made, parts: [{ segment: 0, at: 0, seconds: 10 }] };
    const both = (id: string) => [first, apart].find((r) => r.id === id);
    expect(locate({ recordingId: s.id, segment: 1, seconds: 2 }, both)).toEqual({ recording: apart, at: 2 });
    const old = { ...made, parts: [] };
    expect(locate({ recordingId: s.id, segment: 0, seconds: 2 }, () => old)?.at).toBe(2);
  });
  it('places marks by where each part really starts', () => {
    expect(placeMarks({ segments: [], marks: [{ segment: 1, seconds: 3, label: 'b' }, { segment: 0, seconds: 1, label: 'a' }] }, [0, 60.04])).toEqual([{ at: 1, label: 'a' }, { at: 63, label: 'b' }]);
  });
});

/** Stands in for the browser's recorder. Each `tick` hands over the next piece of a prepared file. */
class PretendRecorder extends EventTarget {
  static made: PretendRecorder[] = [];
  static sound: Uint8Array<ArrayBuffer>;
  static isTypeSupported = (m: string) => m.startsWith('audio/webm');
  state = 'inactive';
  ondataavailable: ((e: { data: Blob }) => void) | null = null;
  onerror: (() => void) | null = null;
  private at = 0;
  start() {
    this.state = 'recording';
    PretendRecorder.made.push(this);
  }
  tick(size = 400) {
    const data = new Blob([PretendRecorder.sound.slice(this.at, this.at + size)]);
    this.at += size;
    this.ondataavailable?.({ data });
  }
  requestData() {
    this.tick(100);
  }
  pause() {
    this.state = 'paused';
  }
  resume() {
    this.state = 'recording';
  }
  stop() {
    this.state = 'inactive';
    this.tick(1e9);
    this.dispatchEvent(new Event('stop'));
  }
}

describe('the recorder', () => {
  let track: { stop: () => void; onended?: () => void; onmute?: () => void; readyState: string };
  let mic: ReturnType<typeof vi.fn>;
  const settled = () => new Promise((r) => setTimeout(r, 20));
  beforeEach(async () => {
    PretendRecorder.made = [];
    PretendRecorder.sound = await pretendRecording(12);
    mic = vi.fn(async () => {
      track = { stop: () => undefined, readyState: 'live' };
      const own = track;
      return { active: true, getTracks: () => [own], getAudioTracks: () => [own] };
    });
    vi.stubGlobal('MediaRecorder', PretendRecorder);
    vi.stubGlobal('navigator', { userAgent: 'Chrome/1', platform: 'Win32', maxTouchPoints: 0, mediaDevices: { getUserMedia: mic }, storage: {} });
    vi.stubGlobal('document', Object.assign(new EventTarget(), { visibilityState: 'visible' }));
    vi.stubGlobal('window', {});
    vi.stubGlobal('addEventListener', () => undefined);
    vi.stubGlobal('removeEventListener', () => undefined);
    hush();
  });
  afterEach(() => vi.unstubAllGlobals());
  const what = () => ({ paperId, week: 2, title: 'Lecture' });
  const last = () => PretendRecorder.made.at(-1)!;

  it('saves as it goes, so another window finds everything after a crash', async () => {
    const service = new RecorderService(db, files);
    expect(await service.start(what())).toBe(true);
    last().tick();
    last().tick();
    service.mark('Exam');
    await settled();
    expect(recordingNow()).toMatchObject({ recordingId: service.get().session!.id, segment: 0, paused: false });
    // The window is gone without a word. The next one looks.
    const next = new RecorderService(db, files);
    const [left] = await next.leftovers();
    expect(left).toMatchObject({ title: 'Lecture', segments: [{ pieces: 2, bytes: 800 }], marks: [{ label: 'Exam' }] });
    const itemId = await next.rescue(left!);
    expect((await db.items.get(itemId!))!.title).toBe('Lecture');
    expect(await next.leftovers()).toEqual([]);
  });
  it('carries on with a recording that was cut short', async () => {
    const service = new RecorderService(db, files);
    await service.start(what());
    last().tick(PretendRecorder.sound.length);
    await settled();
    const next = new RecorderService(db, files);
    expect(await next.start((await next.leftovers())[0]!)).toBe(true);
    expect(next.get().session!.segments).toHaveLength(2);
    const itemId = await next.stop();
    const item = (await db.items.get(itemId!))!;
    expect((await db.recordings.get(item.recordingId!))!.durationSeconds).toBeCloseTo(24, 0);
  });
  it('holds what does not fit in memory, says so, and saves it when there is room', async () => {
    const service = new RecorderService(db, files);
    await service.start(what());
    const full = vi.spyOn(db.local, 'setMany').mockRejectedValue(new DOMException('full', 'QuotaExceededError'));
    last().tick();
    last().tick();
    await settled();
    expect(service.get().unsaved).toBeGreaterThan(0);
    expect(await service.stop()).toBeUndefined();
    expect(service.get()).toMatchObject({ phase: 'interrupted', notSaved: true });
    // It can still be taken away as a file.
    expect((await service.copy())!.blob.size).toBeGreaterThan(500);
    full.mockRestore();
    expect(await service.stop()).toBeTruthy();
    expect(service.get().phase).toBe('idle');
    expect(await db.recordings.list()).toHaveLength(1);
  });
  it('waits when something else takes the microphone, and goes on by itself when it was only unplugged', async () => {
    const service = new RecorderService(db, files);
    await service.start(what());
    last().tick();
    track.onmute!();
    await settled();
    expect(service.get()).toMatchObject({ phase: 'interrupted', why: 'taken' });
    expect(await service.resume()).toBe(true);
    track.onended!();
    await settled();
    expect(service.get().phase).toBe('recording');
    expect(service.get().session!.segments).toHaveLength(3);
  });
  it('does not start recording again while paused', async () => {
    const service = new RecorderService(db, files);
    await service.start(what());
    last().tick();
    service.pause();
    track.onended!();
    await settled();
    expect(service.get().phase).toBe('paused');
    expect(mic).toHaveBeenCalledTimes(1);
    expect(await service.resume()).toBe(true);
    expect(service.get().phase).toBe('recording');
  });
  it('says what is wrong with the microphone', async () => {
    const service = new RecorderService(db, files);
    for (const [name, problem] of [['NotAllowedError', 'refused'], ['NotFoundError', 'none'], ['NotReadableError', 'busy']] as const) {
      mic.mockRejectedValueOnce(new DOMException('', name));
      expect(await service.start(what())).toBe(false);
      expect(service.get()).toMatchObject({ phase: 'idle', problem });
    }
    vi.stubGlobal('MediaRecorder', undefined);
    await service.start(what());
    expect(service.get().problem).toBe('unsupported');
  });
  it('throws a recording away completely', async () => {
    const service = new RecorderService(db, files);
    await service.start(what());
    last().tick();
    await service.discard();
    expect(await db.local.entries('recording-pieces')).toEqual([]);
    expect(await db.items.list()).toEqual([]);
    expect(recordingNow()).toBeNull();
  });
});
