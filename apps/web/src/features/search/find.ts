import type { AskContext, AskResult } from '../../app/feature';
import { paths } from '../../app/paths';
import { openDb } from '../../data/open';
import { itemIcon, placeLabel } from '../papers/kinds';
import { ask } from './client';
import { placeWords } from './place';
import type { Answers } from './search.worker';
import { matchTitle, wordsOf } from './words';

const LIMIT = 10;

/** Papers, then everything in them by name and by what is inside. Things in the open paper come first. */
export async function find(query: string, { paperId }: AskContext, signal: AbortSignal): Promise<AskResult[]> {
  if (!wordsOf(query).length) return [];
  let found: Answers['find'];
  try {
    found = await ask({ type: 'find', query, paperId, limit: LIMIT });
  } catch (error) {
    // Names can still be searched when the index cannot be opened.
    console.warn('Searching names only.', error);
    found = await byName(query);
  }
  if (signal.aborted) return [];
  return [
    ...found.papers.map((p): AskResult => ({
      id: p.id, title: p.name, detail: p.archivedAt ? 'Archived' : p.title, colour: p.colour, to: paths.paper(p.id),
    })),
    ...found.items.map(({ item, paper, inside }): AskResult => ({
      id: item.id, title: item.title, icon: itemIcon(item),
      detail: `${paper.name}, ${inside && inside.pages > 1 && inside.unit !== 'part' ? placeWords(inside.unit, inside.page) : placeLabel(item).toLowerCase()}`,
      ...(inside ? { snippet: inside.snippet } : {}),
      to: !inside ? paths.item(item) : inside.own ? paths.write(item, { at: inside.own, text: inside.passage }) : paths.item(item, inside.page, inside.passage),
    })),
  ];
}

async function byName(query: string): Promise<Answers['find']> {
  const db = openDb();
  const typed = wordsOf(query);
  const [papers, items] = await Promise.all([db.papers.list(), db.items.list()]);
  const byId = new Map(papers.map((p) => [p.id, p]));
  return {
    papers: papers.filter((p) => matchTitle(typed, `${p.name} ${p.title}`)).slice(0, 3),
    items: items.filter((i) => byId.has(i.paperId) && matchTitle(typed, i.title)).slice(0, LIMIT).map((item) => ({ item, paper: byId.get(item.paperId)! })),
  };
}
