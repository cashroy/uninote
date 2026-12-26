import { MAX_AUDIO_BYTES, type SpokenLine, speechSchema } from '@uninote/ai';
import { type Database, type FileStore, newId, type Recording, type TranscriptSegment } from '@uninote/core';
import { useSyncExternalStore } from 'react';
import type { AiService } from '../ask/service';
import { LANGUAGE_OPTIONS } from './transcribe/languages';
import type { TranscribeQueue } from './transcribe/queue';

/**
 * A transcript from Google, with the student's own key. It only ever starts from a button that says so, one recording
 * at a time. `AiService` refuses unless they agreed to the terms, and the built-in AI never gets any sound.
 */

export interface Sending {
  state: 'sending' | 'stopped';
  seconds: number;
  total: number;
  problem: string | null;
}
interface Part {
  of: string;
  at: number;
  lines: TranscriptSegment[];
}
const AREA = 'transcribe';
/** Shorter parts keep the times right, and lose less when the connection drops. */
const STRETCH = 600;

let view: Record<string, Sending> = {};
const listeners = new Set<() => void>();
const stops = new Map<string, AbortController>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};
const show = (id: string, sending: Sending) => {
  view = { ...view, [id]: sending };
  for (const l of [...listeners]) l();
};
export const useSending = (id: string): Sending | undefined => useSyncExternalStore(subscribe, () => view[id]);
export const stopSending = (id: string) => stops.get(id)?.abort();

/** Lines with their place in the whole recording. Times past the end of the part are brought back to it. */
export function placeLines(lines: readonly SpokenLine[], from: number, to: number): TranscriptSegment[] {
  const starts = lines.map((l) => Math.min(from + l.at, to - 0.1));
  return lines.map((l, i) => ({ start: starts[i]!, end: Math.max(starts[i]!, starts[i + 1] ?? to), text: l.text }));
}

interface Tools {
  db: Database;
  files: FileStore;
  ai: Pick<AiService, 'run' | 'get'>;
  queue: Pick<TranscribeQueue, 'cancel'>;
  words: (error: unknown) => string | null;
  open?: (blob: Blob) => Promise<{ seconds: number; piece: (from: number, to: number) => Promise<Blob | undefined>; close: () => void }>;
}

export async function sendToGemini({ db, files, ai, queue, words, open }: Tools, recording: Recording, language: string): Promise<void> {
  const { id } = recording;
  if (stops.has(id) || ai.get().engine !== 'gemini') return;
  const stop = new AbortController();
  stops.set(id, stop);
  let [seconds, total] = [0, recording.durationSeconds];
  show(id, { state: 'sending', seconds, total, problem: null });
  let problem: string | null = null;
  let reader: Awaited<ReturnType<NonNullable<Tools['open']>>> | undefined;
  try {
    // Or this device would make one as well.
    await queue.cancel(id);
    const file = recording.fileId ? await db.files.get(recording.fileId) : undefined;
    const blob = file && (await files.open(file).catch(() => undefined));
    if (!blob) {
      problem = 'The sound is not on this device, and it could not be fetched from your Drive. Check your connection.';
      return;
    }
    reader = await (open ?? (async (b) => (await import('./media')).AudioReader.open(b)))(blob);
    total = reader.seconds;
    const key = `gemini/${id}`;
    const saved = await db.local.get<Part>(AREA, key);
    const of = `${recording.fileId}/${language}`;
    const part: Part = saved?.of === of ? saved : { of, at: 0, lines: [] };
    const step = Math.min(STRETCH, (MAX_AUDIO_BYTES * 0.9) / Math.max(1, blob.size / total));
    while (part.at < total - 0.05) {
      seconds = part.at;
      show(id, { state: 'sending', seconds, total, problem: null });
      const to = Math.min(total, part.at + step);
      const audio = await reader.piece(part.at, to);
      stop.signal.throwIfAborted();
      if (audio) {
        const request = LANGUAGE_OPTIONS.find((l) => l.value === language)?.label ?? '';
        const lines = await ai.run({ task: 'transcribe', input: { request }, schema: speechSchema, audio, signal: stop.signal });
        part.lines = [...part.lines, ...placeLines(lines, part.at, to)];
      }
      part.at = to;
      await db.local.set(AREA, key, part);
    }
    stop.signal.throwIfAborted();
    await db.recordings.update(id, { transcript: part.lines, transcriptState: 'done', transcriptId: newId(), transcriptBy: null, language });
    await db.local.remove(AREA, key);
  } catch (error) {
    problem = (error as Error)?.name === 'NoAudio' ? 'The sound in this file could not be read.' : stop.signal.aborted ? null : words(error);
  } finally {
    reader?.close();
    stops.delete(id);
    show(id, { state: 'stopped', seconds, total, problem });
  }
}
