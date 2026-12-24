import 'fake-indexeddb/auto';
import { createHash } from 'node:crypto';
import { type Database, FileStore, indexedDbBackend, newId, openDatabase, type Recording } from '@uninote/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RATE } from './media';
import { SpeechError } from './transcribe/client';
import { moonshineText, whisperText } from './transcribe/engine';
import { BANDS, FRAMES, logMel } from './transcribe/mel';
import { type QueueOptions, type SpeechWorkerLike, TranscribeQueue } from './transcribe/queue';
import { type Model, ModelStore } from './transcribe/store';
import { cutPoint, isSilent, level, linesOf as split, tidy } from './transcribe/windows';
import { asText, asVtt, correct, findLine, lineAt, linesOf, pagesOf } from './transcript';

afterEach(() => vi.restoreAllMocks());
const tone = (seconds: number, loud = 0.2) => Float32Array.from({ length: seconds * RATE }, (_, i) => Math.sin(i / 5) * loud);

describe('cutting sound for a model', () => {
  it('cuts in the pause, not in the middle of a word', () => {
    const sound = tone(14);
    sound.fill(0, 11 * RATE, 11.5 * RATE);
    expect(cutPoint(sound) / RATE).toBeGreaterThan(10.9);
    expect(cutPoint(sound) / RATE).toBeLessThan(11.6);
  });
  it('knows silence from a quiet voice', () => {
    expect(isSilent(new Float32Array(RATE * 5))).toBe(true);
    const quiet = new Float32Array(RATE * 5);
    quiet.set(tone(1, 0.01), RATE * 2);
    expect(isSilent(quiet)).toBe(false);
  });
  it('makes a quiet hall louder, but not without end', () => {
    expect(Math.max(...level(tone(0.1, 0.15)))).toBeCloseTo(0.6, 1);
    expect(Math.max(...level(tone(0.1, 0.01)))).toBeCloseTo(0.08, 2);
    expect(Math.max(...level(tone(0.1, 0.9)))).toBeCloseTo(0.9, 1);
  });
  it('takes out loops and sounds, and leaves real repeats', () => {
    expect(tidy('Thank you. Thank you. Thank you. Thank you. Thank you.')).toBe('Thank you.');
    expect(tidy('so so so many (applause) [Music] things')).toBe('so so so many things');
    expect(tidy('f(x) is x squared (as we saw)')).toBe('f(x) is x squared (as we saw)');
  });
  it('makes a line of each sentence, with times in order that fill the stretch', () => {
    const lines = split('A stack is last in, first out. A queue is first in, first out, like the one at the bakery. Ok.', 100, 110);
    expect(lines.map((l) => l.text)).toEqual(['A stack is last in, first out.', 'A queue is first in, first out, like the one at the bakery. Ok.']);
    expect([lines[0]!.start, lines[1]!.end]).toEqual([100, 110]);
    expect(lines[1]!.start).toBe(lines[0]!.end);
    expect(split('word '.repeat(200), 0, 14).every((l) => l.text.length <= 220)).toBe(true);
    expect(split('  ', 0, 14)).toEqual([]);
    expect(split('Pi is 3.14 exactly. No it is not at all.', 0, 5)[0]!.text).toContain('3.14 exactly.');
  });
  it('draws sound the way Whisper reads it', () => {
    const mel = logMel(tone(2, 0.5));
    expect(mel).toHaveLength(BANDS * FRAMES);
    // One steady pitch, 16000 / (2 pi 5) = 509 Hz, is strongest in the band that holds it.
    const column = Array.from({ length: BANDS }, (_, b) => mel[b * FRAMES + 100]!);
    const top = column.indexOf(Math.max(...column));
    expect(top).toBeGreaterThan(10);
    expect(top).toBeLessThan(16);
    const spread = mel.reduce((a, b) => Math.max(a, b)) - mel.reduce((a, b) => Math.min(a, b));
    expect(spread).toBeLessThanOrEqual(2.001);
  });
  it('puts pieces of words together, including letters made of several bytes', () => {
    expect(moonshineText([1, 2, 3, 4, 0], ['</s>', '▁caf', '<0xC3>', '<0xA9>', '▁now'])).toBe('café now');
    expect(whisperText([0, 1], ['ĠcafÃ', '©'])).toBe('café');
  });
});

describe('a transcript', () => {
  const lines = [{ start: 0, end: 4, text: 'Welcome back everyone.' }, { start: 4, end: 9, text: 'Today is about recursion.' }, { start: 125, end: 130, text: 'The base case stops it. <b>' }];
  const recording = { id: 'r', transcript: lines, transcriptId: 'one', transcriptState: 'done' } as unknown as Recording;
  it('shows corrections, but not those made to an older transcript', () => {
    expect(linesOf({ ...recording, e1: { transcriptId: 'one', text: 'fixed' } })[1]!.text).toBe('fixed');
    expect(linesOf({ ...recording, e1: { transcriptId: 'old', text: 'fixed' } })[1]!.text).toBe('Today is about recursion.');
  });
  it('knows which line is being said', () => {
    expect([0, 3.9, 4, 60, 125, 999].map((s) => lineAt(lines, s))).toEqual([0, 0, 1, 1, 2, 2]);
    expect(lineAt([{ start: 5, end: 6, text: 'x' }], 1)).toBe(-1);
  });
  it('is read in pages of two minutes', () => expect(pagesOf(lines)).toEqual(['Welcome back everyone. Today is about recursion.', 'The base case stops it. <b>']));
  it('finds the line a citation points at, also when it runs on into the next', () => {
    expect(findLine(lines, 'the base case stops', 2)).toBe(2);
    expect(findLine(lines, 'back everyone today is about recursion', 1)).toBe(0);
    expect(findLine(lines, 'recursion the', null)).toBe(1);
    expect(findLine(lines, 'nothing like it at all', 1)).toBe(-1);
  });
  it('can be taken away as text and captions', () => {
    expect(asText('Lecture', lines)).toContain('[2:05] The base case');
    expect(asVtt(lines)).toContain('00:02:05.000 --> 00:02:10.000\nThe base case stops it. &lt;b&gt;');
  });
});

describe('downloading a model', () => {
  const bytes = new Uint8Array(1000).map((_, i) => i % 251);
  const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');
  // Pieces are 16 MB in the real list, so a small model has one for each file.
  const models: Record<string, Model> = { tiny: { name: 'Tiny', folder: 'tiny-1', files: [{ name: 'a', size: 1000, hashes: [sha(bytes)] }, { name: 'b', size: 4, hashes: [sha(bytes.slice(0, 4))] }] } };
  class PretendCache {
    kept = new Map<string, ArrayBuffer>();
    async match(key: string | Request) {
      const b = this.kept.get(typeof key === 'string' ? key : key.url);
      return b && new Response(b);
    }
    async put(key: string, value: Response) {
      this.kept.set(key, await value.arrayBuffer());
    }
    async keys() {
      return [...this.kept.keys()].map((url) => ({ url }));
    }
    async delete(key: string | { url: string }) {
      return this.kept.delete(typeof key === 'string' ? key : key.url);
    }
  }
  const setUp = (answers: (path: string) => Response | Promise<Response>) => {
    let cache: PretendCache | undefined;
    const asked: string[] = [];
    const make = (runtime = 'http://x/app/assets/ort-1.wasm') => new ModelStore({
      base: '/app/', runtime,
      caches: { open: async () => (cache ??= new PretendCache()), has: async () => !!cache, delete: async () => ((cache = undefined), true) } as unknown as CacheStorage,
      fetch: (async (path: string) => (asked.push(path), answers(path))) as unknown as typeof fetch,
    }, models);
    return { make, asked, cache: () => cache };
  };
  const good = (path: string) => new Response(path.endsWith('a.0') ? bytes : path.endsWith('b.0') ? bytes.slice(0, 4) : 'wasm');

  it('keeps checked pieces, and puts files together again without asking twice', async () => {
    const { make, asked } = setUp(good);
    const progress: number[] = [];
    expect(await make().has('tiny')).toBe(false);
    await make().download('tiny', (done, total) => progress.push(done / total));
    expect(progress.at(-1)).toBe(1);
    expect(await make().has('tiny')).toBe(true);
    expect(await make().read('tiny', 'a')).toEqual(bytes);
    await make().download('tiny');
    expect(asked).toHaveLength(3);
    // After an update the runtime has another address. The model stays.
    await make('http://x/app/assets/ort-2.wasm').readRuntime();
    expect(asked.at(-1)).toContain('ort-2');
  });
  it('refuses a piece that was changed on the way, and carries on from the good ones', async () => {
    let bad = true;
    const { make, asked } = setUp((p) => (p.endsWith('b.0') && bad ? new Response('evil') : good(p)));
    await expect(make().download('tiny')).rejects.toMatchObject({ problem: 'damaged' });
    expect(await make().has('tiny')).toBe(false);
    bad = false;
    await make().download('tiny');
    expect(asked.filter((p) => p.endsWith('a.0'))).toHaveLength(1);
  });
  it('tells being offline from a copy of the app without models', async () => {
    await expect(setUp(() => Promise.reject(new TypeError('x'))).make().download('tiny')).rejects.toMatchObject({ problem: 'offline' });
    await expect(setUp(() => new Response('<html>', { headers: { 'Content-Type': 'text/html' } })).make().download('tiny')).rejects.toMatchObject({ problem: 'not-offered' });
  });
  it('takes everything away with the last model', async () => {
    const { make, cache } = setUp(good);
    await make().download('tiny');
    await make().remove('tiny');
    expect(cache()).toBeUndefined();
  });
});

describe('the queue', () => {
  let db: Database;
  let files: FileStore;
  let now = 1_000_000;
  let heard: number;
  let fail: (n: number) => Error | null;
  let seconds: number;
  beforeEach(async () => {
    db = await openDatabase({ name: `queue-${newId()}` });
    files = new FileStore(db, [indexedDbBackend(db)]);
    await db.local.set('transcribe', 'models', ['english']);
    [heard, fail, seconds, now] = [0, () => null, 60, 1_000_000];
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  });
  const worker = (): SpeechWorkerLike => ({
    has: async () => true, download: async () => undefined, remove: async () => undefined, load: async () => undefined, close: () => undefined,
    hear: async (samples) => {
      const error = fail(++heard);
      if (error) throw error;
      return `Heard ${Math.round(samples.length / RATE)} seconds of a talk.`;
    },
  });
  const queue = (options: QueueOptions = {}) => new TranscribeQueue(db, files, {
    worker, phone: false, now: () => now, open: async () => ({ seconds, samples: async (from, to) => tone(to - from), close: () => undefined }), ...options,
  });
  const add = async (patch: Partial<Recording> = {}, on = db) => {
    const { file } = await files.add(new Blob([newId()]), 'a.webm');
    return on.recordings.create({ paperId: 'p', title: 'L', fileId: file.id, recordedAt: 1, durationSeconds: 60, transcriptState: 'waiting', ...patch });
  };

  it('writes the whole recording in order, once, and forgets its workings', async () => {
    const q = queue();
    const r = await add();
    await q.make((await q.next())!);
    const done = (await db.recordings.get(r.id))!;
    expect(done).toMatchObject({ transcriptState: 'done', transcriptBy: null });
    expect(done.transcriptId).toBeTruthy();
    expect(done.transcript[0]!.start).toBe(0);
    expect(done.transcript.at(-1)!.end).toBeCloseTo(60, 0);
    expect(done.transcript.every((l, i, all) => i === 0 || l.start >= all[i - 1]!.end - 0.2)).toBe(true);
    expect(await db.local.get('transcribe', `part/${r.id}`)).toBeUndefined();
    expect(await q.next()).toBeUndefined();
  });
  it('carries on from where it was when the app closed', async () => {
    seconds = 300;
    const r = await add();
    fail = (n) => (n === 10 ? new Error('closed') : null);
    await queue().make((await queue().next())!);
    const before = heard;
    await queue().make((await db.recordings.get(r.id))!);
    expect((await db.recordings.get(r.id))!.transcriptState).toBe('done');
    // Most of the first nine did not have to be done again.
    expect(heard - before).toBeLessThan(300 / 8);
    expect((await db.recordings.get(r.id))!.transcript.at(-1)!.end).toBeCloseTo(300, 0);
  });
  it('leaves a recording that another device took, until that lapses', async () => {
    const q = queue();
    const r = await add({ transcriptBy: { deviceId: 'other', until: now + 1000 } });
    expect(await q.next()).toBeUndefined();
    now += 2000;
    expect((await q.next())?.id).toBe(r.id);
  });
  it('stops when another device takes it halfway', async () => {
    const r = await add();
    const q = queue({ worker: () => ({ ...worker(), hear: async () => (++heard === 2 && (await db.recordings.update(r.id, { transcriptBy: { deviceId: 'other', until: now + 1e6 } })), 'x y z') }) });
    await q.make(r);
    expect(heard).toBe(2);
    expect((await db.recordings.get(r.id))!.transcriptState).toBe('waiting');
  });
  it('is only done on a phone when asked for', async () => {
    const q = queue({ phone: true });
    const r = await add();
    expect(await q.next()).toBeUndefined();
    await q.want(r.id, 'en');
    expect((await q.next())?.id).toBe(r.id);
  });
  it('waits while recording, and for a model for that language', async () => {
    let busy = true;
    const q = queue({ busy: () => busy });
    await add();
    expect(await q.next()).toBeUndefined();
    busy = false;
    expect(await q.next()).toBeTruthy();
    await db.recordings.update((await q.next())!.id, { language: 'mi' });
    expect(await q.next()).toBeUndefined();
  });
  it('gives up after three tries without getting anywhere, and can be asked again', async () => {
    const q = queue();
    const r = await add();
    fail = () => new SpeechError('failed');
    for (let i = 0; i < 3; i++) await q.make((await db.recordings.get(r.id))!);
    expect((await db.recordings.get(r.id))!.transcriptState).toBe('failed');
    expect(q.get().problems[r.id]).toBe('failed');
    fail = () => null;
    await q.want(r.id, 'en');
    await q.make((await q.next())!);
    expect((await db.recordings.get(r.id))!.transcriptState).toBe('done');
  });
  it('asks for the download again when the browser cleared the model', async () => {
    const q = queue({ worker: () => ({ ...worker(), load: async () => Promise.reject(new SpeechError('missing')) }) });
    const r = await add();
    await q.make((await q.next())!);
    expect(q.get().models).toEqual({ english: false, many: false });
    expect((await db.recordings.get(r.id))!.transcriptState).toBe('waiting');
  });
  it('can be cancelled', async () => {
    const r = await add();
    const q: TranscribeQueue = queue({ worker: () => ({ ...worker(), hear: async () => (++heard === 2 && (await q.cancel(r.id)), 'x y z') }) });
    await q.make(r);
    expect(heard).toBe(2);
    expect(await db.recordings.get(r.id)).toMatchObject({ transcriptState: 'none', transcript: [], transcriptBy: null });
    expect(q.get().job).toBeNull();
  });
  it('keeps a correction small, and can take it back', async () => {
    const q = queue();
    await add();
    const r = (await q.next())!;
    await q.make(r);
    const seq = (await db.log.position()).seq;
    const undo = await correct(db, (await db.recordings.get(r.id))!, 0, 'Fixed');
    expect(JSON.stringify(await db.log.since(seq)).length).toBeLessThan(500);
    expect(linesOf((await db.recordings.get(r.id))!)[0]!.text).toBe('Fixed');
    await undo();
    expect(linesOf((await db.recordings.get(r.id))!)[0]!.text).toMatch(/^Heard/);
  });
});
