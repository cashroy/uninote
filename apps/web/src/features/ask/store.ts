import { AiError, answerSchema, byteLength, checkAnswer, type CheckedAnswer, cutToBytes, type Passage as Sent } from '@uninote/ai';
import { type Database, type FileStore, newId } from '@uninote/core';
import { ask as askIndex } from '../search/client';
import type { FoundPassage } from '../search/search.worker';
import { findPassages } from '../search/passages';
import { readMeta } from '../search/text/store';
import { formatOf, hasText } from '../viewer/format';
import type { AiService } from './service';
import { problemWords } from './words';

/** One question and its answer. Kept on this device only, because it is a scrap, not a note. */
export interface Asked {
  id: string;
  question: string;
  /** Where to look. Both null is everywhere. */
  paperId: string | null;
  itemId: string | null;
  at: number;
  /** `new` is answered as soon as it is opened. `asking` that nobody is working on was cut short. */
  state: 'new' | 'asking' | 'done' | 'failed';
  answer?: CheckedAnswer;
  /** Nothing in the student's documents had these words, so the AI was not asked. */
  nothing?: boolean;
  sources?: { itemId: string; title: string; page: number | null; unit: string }[];
  problem?: string;
}

const AREA = 'ask';
const KEEP = 30;

const listeners = new Set<() => void>();
const changed = () => listeners.forEach((l) => l());
export const onAsked = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

/** Kept as one list, since it is short and always shown whole. Writes take turns. */
const read = async (db: Database) => (await db.local.get<Asked[]>(AREA, 'list')) ?? [];
let turn: Promise<unknown> = Promise.resolve();
function edit(db: Database, change: (list: Asked[]) => Asked[]): Promise<void> {
  const next = turn.then(async () => {
    await db.local.set(AREA, 'list', change(await read(db)).slice(0, KEEP));
    changed();
  });
  turn = next.catch(() => undefined);
  return next;
}
export const listAsked = read;

export async function addQuestion(db: Database, asked: Pick<Asked, 'question' | 'paperId' | 'itemId'>): Promise<string> {
  const id = newId();
  await edit(db, (list) => [{ ...asked, question: asked.question.trim().slice(0, 1000), id, at: Date.now(), state: 'new' }, ...list]);
  return id;
}
export const patchAsked = (db: Database, id: string, patch: Partial<Asked>) => edit(db, (list) => list.map((a) => (a.id === id ? { ...a, ...patch } : a)));
export const removeAsked = (db: Database, id: string) => edit(db, (list) => list.filter((a) => a.id !== id));
export const restoreAsked = (db: Database, asked: Asked[]) => edit(db, (list) => [...list, ...asked].sort((a, b) => b.at - a.at));
export const clearAsked = (db: Database) => edit(db, () => []);

/** As many of the best passages as fit, in order of how well they match. */
export function fit(found: readonly FoundPassage[], max: number): (Sent & Pick<FoundPassage, 'unit'>)[] {
  const out: (Sent & Pick<FoundPassage, 'unit'>)[] = [];
  let left = max;
  for (const { itemId, title, page, unit, text } of found) {
    const cost = 40 + byteLength(title);
    if (left < cost + 400) break;
    const cut = cutToBytes(text, left - cost);
    out.push({ itemId, title, page, unit, text: cut });
    left -= cost + byteLength(cut);
  }
  return out;
}

/** Long enough for ordinary files. A very long book is not worth holding up the answer for. */
const PATIENCE = 20_000;

/** Waits for files that were only just added, or asking about one straight away would find nothing. */
async function untilRead(db: Database, files: FileStore, { paperId, itemId }: Asked, signal: AbortSignal): Promise<void> {
  const until = Date.now() + PATIENCE;
  const items = (await db.items.list(paperId ? { where: { paperId } } : {})).filter((i) => i.fileId && (!itemId || i.id === itemId));
  const waiting = async () => {
    for (const { fileId } of items) {
      const file = await db.files.get(fileId!);
      if (!file || !hasText(formatOf(file))) continue;
      if (((await readMeta(db, file.id))?.state ?? 'waiting') === 'waiting' && (await files.has(file.id))) return true;
    }
    return (await askIndex({ type: 'status' })).busy;
  };
  // Twice in a row, because the index hears about a file that is done a moment later.
  for (let settled = 0; settled < 2 && Date.now() < until && !signal.aborted; ) {
    settled = (await waiting()) ? 0 : settled + 1;
    if (settled < 2) await new Promise((resolve) => setTimeout(resolve, 200));
  }
}

/** What is being worked on now, so that leaving the page and coming back does not ask twice. */
const working = new Map<string, AbortController>();
export const isWorking = (id: string) => working.has(id);
export const stopAsking = (id: string) => working.get(id)?.abort();

export async function answerQuestion(db: Database, files: FileStore, ai: AiService, asked: Asked): Promise<void> {
  const { id, question, paperId, itemId } = asked;
  if (working.has(id)) return;
  const stop = new AbortController();
  working.set(id, stop);
  const finish = async (patch: Partial<Asked>) => {
    working.delete(id);
    await patchAsked(db, id, patch);
  };
  try {
    await patchAsked(db, id, { state: 'asking', problem: undefined, nothing: undefined });
    await untilRead(db, files, asked, stop.signal);
    stop.signal.throwIfAborted();
    const found = await findPassages(question, { limit: 8, ...(itemId ? { itemIds: [itemId] } : paperId ? { paperIds: [paperId] } : {}) });
    // Less than the free AI can take, so that a day's share goes further.
    const passages = fit(found, Math.min(ai.maxInput - 2000, 60_000, ai.get().engine === 'builtin' ? 12_000 : Infinity));
    if (!passages.length) return await finish({ state: 'done', nothing: true, answer: { parts: [], unsupported: [] }, sources: [] });
    const answer = await ai.run({
      task: 'answer', schema: answerSchema, signal: stop.signal,
      input: { request: question, passages: passages.map(({ unit: _, ...p }) => p) },
    });
    if (stop.signal.aborted) throw new DOMException('Stopped', 'AbortError');
    await finish({ state: 'done', answer: checkAnswer(answer, passages), sources: passages.map(({ itemId, title, page, unit }) => ({ itemId, title: title ?? '', page, unit })) });
  } catch (error) {
    if (error instanceof AiError && error.problem === 'offline') {
      // It waits its turn and is asked once there is a connection. Looking first closes the gate, or it would be tried in a loop.
      const now = await ai.look();
      if (!now.ok) return finish({ state: 'new' });
    }
    const stopped = stop.signal.aborted && !(error instanceof AiError);
    await finish({ state: 'failed', problem: stopped ? 'Stopped.' : (problemWords(error) ?? 'Stopped.') });
  }
}
