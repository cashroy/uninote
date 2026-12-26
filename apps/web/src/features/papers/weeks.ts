import type { Paper } from '@uninote/core';
import { useLibrary } from '../../data';
import { ANY_WEEK, weekLabel } from './kinds';

/** Every week a paper has, plus any that its items already use. */
export function useWeekOptions(paper: Pick<Paper, 'termId'> | null, used: readonly (number | null)[] = []) {
  const { terms, term } = useLibrary();
  const own = terms.find((t) => t.id === paper?.termId) ?? term;
  const last = Math.max(own?.weekCount ?? 12, ...used.map((w) => w ?? 0));
  return [{ value: 'none', label: ANY_WEEK }, ...Array.from({ length: last }, (_, i) => ({ value: String(i + 1), label: weekLabel(i + 1) }))];
}
