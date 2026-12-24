import type { Item } from '@uninote/core';

/** Every in-app address, so links do not break when one moves. */
export const paths = {
  today: '/',
  plan: '/plan',
  study: '/study',
  focus: '/focus',
  papers: '/papers',
  allPapers: '/papers/all',
  paper: (paperId: string, tab = '') => `/papers/${paperId}${tab && `/${tab}`}`,
  /** Opens a file, note, recording or link. `page` jumps to a page or slide, from 1. */
  item: (item: Pick<Item, 'id'>, page?: number) => `/items/${item.id}${page ? `?page=${page}` : ''}`,
  settings: (section?: string) => `/settings${section ? `#${section}` : ''}`,
  welcome: '/welcome',
};
