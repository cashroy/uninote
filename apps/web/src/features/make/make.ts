import { type AiInput, cardsSchema, cutToBytes, type MadeCard, type MadeQuestion, type Passage, quizSchema, sizeOf, textSchema } from '@uninote/ai';
import { type Database, type Item, newId, type SourceRef } from '@uninote/core';
import { cleanMarkdown, sourceList } from '../ask/clean';
import type { AiService } from '../ask/service';
import { addItem } from '../papers/items';
import { type ItemText, readItemText } from '../search/passages';
import { placeWords } from '../search/place';

export type TextKind = 'summary' | 'explainer' | 'formula-sheet';
export type Kind = TextKind | 'cards' | 'quiz';
export const KINDS: { value: Kind; label: string; hint: string; counts?: number[] }[] = [
  { value: 'summary', label: 'Summary', hint: 'The main ideas, then the details that matter' },
  { value: 'explainer', label: 'Study guide', hint: 'Each topic in plain words, with things to check yourself on' },
  { value: 'formula-sheet', label: 'Formula sheet', hint: 'Every formula, what the symbols mean and when to use it' },
  { value: 'cards', label: 'Flashcards', hint: 'A question or term on the front, the answer on the back', counts: [6, 12, 20] },
  { value: 'quiz', label: 'Practice questions', hint: 'Mostly multiple choice, with a reason for each answer', counts: [5, 8, 12] },
];
export const kindOf = (kind: Kind) => KINDS.find((k) => k.value === kind)!;

export interface Source {
  item: Item;
  text: ItemText;
}
export async function readSources(db: Database, items: readonly Item[]): Promise<Source[]> {
  return Promise.all(items.map(async (item) => ({ item, text: (await readItemText(db, item.id)) ?? { state: 'unsupported', unit: 'part', pages: [] } })));
}

/** The pages to send, from 1. Pages with no words are left out. */
export function passagesOf(sources: readonly Source[], range?: { from: number; to: number }): Passage[] {
  return sources.flatMap(({ item, text }) =>
    text.pages.flatMap((words, i) => (words.trim() && (!range || (i + 1 >= range.from && i + 1 <= range.to)) ? [{ itemId: item.id, title: item.title, page: i + 1, text: words }] : [])));
}
export const inputOf = (passages: Passage[], request: string, count?: number): AiInput => ({ request, passages, ...(count ? { count } : {}) });
/** Adds the start of a past paper after the material, as an example of how questions are asked. `room` is in the units of `sizeOf`. */
export function withExample(input: AiInput, example: Source, room: number): AiInput {
  const passages = passagesOf([example], { from: 1, to: lastThatFits(example, 1, room) }).map((p) => ({ ...p, text: cutToBytes(p.text, room) }));
  const about = input.passages?.length ?? 0;
  if (!passages.length) return input;
  const note = `S${about + 1} and after are a past paper. Follow only how it asks: kind, length and difficulty. Do not copy it, and take facts only from the sources before it.`;
  return { ...input, request: [note, input.request].filter(Boolean).join('\n'), passages: [...(input.passages ?? []), ...passages] };
}
/** The last page that still fits when starting at `from`. */
export function lastThatFits(source: Source, from: number, max: number): number {
  let to = from;
  while (to < source.text.pages.length && sizeOf(inputOf(passagesOf([source], { from, to: to + 1 }), '')) <= max) to++;
  return to;
}

export type Made =
  | { kind: TextKind; body: string; used: number[]; passages: Passage[] }
  | { kind: 'cards'; cards: MadeCard[]; passages: Passage[] }
  | { kind: 'quiz'; questions: MadeQuestion[]; passages: Passage[] };

export async function make(ai: AiService, kind: Kind, input: AiInput, signal: AbortSignal, about = input.passages?.length ?? 0): Promise<Made> {
  // Anything after the first `about` is only an example, so nothing can come from it.
  const passages = (input.passages ?? []).slice(0, about);
  if (kind === 'cards') return { kind, passages, cards: await ai.run({ task: kind, input, schema: cardsSchema(passages.length), signal }) };
  if (kind === 'quiz') return { kind, passages, questions: await ai.run({ task: kind, input, schema: quizSchema(passages.length), signal }) };
  const written = await ai.run({ task: kind, input, schema: textSchema, signal });
  return { kind, passages, ...cleanMarkdown(written, passages) };
}

const refOf = (passages: readonly Passage[], at: number | null): SourceRef | null => {
  const p = at === null ? undefined : passages[at];
  return p ? { itemId: p.itemId, page: p.page } : null;
};
const placeOf = (sources: readonly Source[], { itemId, page }: Passage) => {
  const source = sources.find((s) => s.item.id === itemId);
  return `${source?.item.title ?? 'Document'}${page ? `, ${placeWords(source?.text.unit ?? 'page', page)}` : ''}`;
};

/** Saves what was made as an ordinary item in the paper, and returns the item's id. */
export async function saveMade(db: Database, made: Made, { paperId, week, title, engine, sources }: { paperId: string; week: number | null; title: string; engine: string; sources: readonly Source[] }): Promise<string> {
  const refs = sources.map((s): SourceRef => ({ itemId: s.item.id, page: null }));
  return db.write(async (tx) => {
    if (made.kind === 'cards') {
      const deck = await tx.decks.create({ paperId, title, sources: refs });
      for (const [position, { front, back, source }] of made.cards.entries()) await tx.cards.create({ deckId: deck.id, front, back, position, source: refOf(made.passages, source) });
      return (await addItem(tx, { paperId, type: 'deck', title, week, deckId: deck.id })).id;
    }
    if (made.kind === 'quiz') {
      const quiz = await tx.quizzes.create({ paperId, title, sources: refs, questions: made.questions.map(({ source, ...q }) => ({ id: newId(), ...q, source: refOf(made.passages, source) })) });
      return (await addItem(tx, { paperId, type: 'quiz', title, week, quizId: quiz.id })).id;
    }
    const cited = made.used.map((i) => ({ itemId: made.passages[i]!.itemId, page: made.passages[i]!.page, label: placeOf(sources, made.passages[i]!) }));
    const from = cited.length ? cited : sources.map((s) => ({ itemId: s.item.id, page: null, label: s.item.title }));
    const body = ['*Made with AI. Check it against the sources.*', made.body, '## Sources', sourceList(from)].join('\n\n');
    const note = await tx.notes.create({ title, body, paperId });
    await tx.summaries.create({ paperId, kind: made.kind, title, engine, noteId: note.id, sources: from.map(({ itemId, page }) => ({ itemId, page })) });
    return (await addItem(tx, { paperId, type: 'note', kind: 'note', title, week, noteId: note.id })).id;
  });
}
