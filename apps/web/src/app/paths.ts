import type { Item } from '@uninote/core';

/** Every in-app address, so links do not break when one moves. */
export const paths = {
  today: '/',
  plan: '/plan',
  study: '/study',
  /** Opens the details of one task on top of the plan. */
  task: (taskId: string) => `/plan?task=${taskId}`,
  focus: '/focus',
  focusOn: (taskId: string) => `/focus?task=${taskId}`,
  papers: '/papers',
  allPapers: '/papers/all',
  paper: (paperId: string, tab = '') => `/papers/${paperId}${tab && `/${tab}`}`,
  /** Things that were deleted and can still be brought back. */
  deleted: '/papers/deleted',
  /**
   * Opens a file, note, recording or link. `page` jumps to a page, slide, sheet or part, from 1.
   * `passage` is a few words from that page, to scroll to and pick out.
   */
  item: (item: Pick<Item, 'id'>, page?: number, passage?: string) => {
    const query = new URLSearchParams({ ...(page ? { page: String(page) } : {}), ...(passage ? { text: passage.slice(0, 200) } : {}) }).toString();
    return `/items/${item.id}${query && `?${query}`}`;
  },
  settings: (section?: string) => `/settings${section ? `#${section}` : ''}`,
  welcome: '/welcome',
};
