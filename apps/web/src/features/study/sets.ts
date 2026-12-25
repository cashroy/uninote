import type { Item } from '@uninote/core';

/** What cards can be about: something to read or listen to. */
export const isDocument = (item: Pick<Item, 'type'>) => item.type !== 'deck' && item.type !== 'quiz';
export const byWeek = (a: Item, b: Item) => (a.week ?? 999) - (b.week ?? 999) || a.position - b.position || a.createdAt - b.createdAt;
