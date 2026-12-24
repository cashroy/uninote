import type { AskContext, AskResult } from '../../app/feature';
import { itemIcon } from '../papers/kinds';
import { paths } from '../../app/paths';
import { openDb } from '../../data/open';

/** Every word typed must start a word in the text. */
export function matches(query: string, text: string): boolean {
  const plain = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  const words = plain(text).split(/[^\p{L}\p{N}]+/u);
  return plain(query).split(/[^\p{L}\p{N}]+/u).filter(Boolean).every((q) => words.some((w) => w.startsWith(q)));
}

const LIMIT = 8;

/** Finds papers and items by name. Items in the open paper come first. */
export async function find(query: string, { paperId }: AskContext, _signal: AbortSignal): Promise<AskResult[]> {
  if (!/[\p{L}\p{N}]/u.test(query)) return [];
  const db = openDb();
  const [papers, items] = await Promise.all([db.papers.list(), db.items.list()]);
  const byId = new Map(papers.map((p) => [p.id, p]));
  const foundPapers = papers
    .filter((p) => matches(query, `${p.name} ${p.title}`))
    .map((p): AskResult => ({ id: p.id, title: p.name, detail: p.archivedAt ? 'Archived' : p.title, colour: p.colour, to: paths.paper(p.id) }));
  const foundItems = items
    .filter((i) => byId.has(i.paperId) && matches(query, i.title))
    .sort((a, b) => Number(b.paperId === paperId) - Number(a.paperId === paperId) || (b.week ?? 0) - (a.week ?? 0) || a.title.localeCompare(b.title))
    .map((i): AskResult => ({
      id: i.id, title: i.title, icon: itemIcon(i),
      detail: `${byId.get(i.paperId)!.name}${i.week ? `, week ${i.week}` : ''}`, to: paths.item(i),
    }));
  return [...foundPapers.slice(0, 4), ...foundItems].slice(0, LIMIT);
}
