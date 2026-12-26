import type { Item } from '@uninote/core';

/** Every in-app address, so links do not break when one moves. */
export const paths = {
  today: '/',
  plan: '/plan',
  study: '/study',
  /** Goes over cards: what is due, in one deck, one paper, or what a test covers. `all` takes every card, due or not. */
  studyCards: (scope: { deck?: string; paper?: string; test?: string; topic?: string; all?: boolean } = {}) => {
    const { all, ...ids } = scope;
    const query = new URLSearchParams({ ...ids, ...(all ? { all: '1' } : {}) }).toString();
    return `/study/cards${query && `?${query}`}`;
  },
  /** One sitting of practice questions: under way, or its results. */
  attempt: (attemptId: string) => `/study/questions/${attemptId}`,
  /** Getting ready for a test or exam. */
  testPrep: (taskId: string) => `/study/test/${taskId}`,
  /** Opens the details of one task on top of the plan. */
  task: (taskId: string) => `/plan?task=${taskId}`,
  focus: '/focus',
  focusOn: (taskId: string) => `/focus?task=${taskId}`,
  /** The recording that is being made. */
  record: '/record',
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
  /** Writing on a PDF or slides. `at` is the id of a handwritten page, for one the student put between the others. `text` marks words, as above. */
  write: (item: Pick<Item, 'id'>, { page, at, text }: { page?: number | null; at?: string | null; text?: string } = {}) =>
    `/items/${item.id}?${new URLSearchParams({ write: '1', ...(page ? { page: String(page) } : {}), ...(at ? { at } : {}), ...(text ? { text: text.slice(0, 200) } : {}) }).toString()}`,
  /** A question that was asked, or without one, the page for asking. */
  ask: (id = '') => `/ask${id && `/${id}`}`,
  /** Reads the assessments out of a paper outline. */
  outline: (item: Pick<Item, 'id'>) => `/outline/${item.id}`,
  /** A copy someone shared. The code comes after the #, so that no server is ever sent it in an address. */
  shared: (code: string) => `/shared#${code}`,
  settings: (section?: string) => `/settings${section ? `#${section}` : ''}`,
  welcome: '/welcome',
  /** Only in the desktop app: brings over a version 1 library. */
  import: '/import',
  /** Only in the desktop app: brings in files from the student's Moodle. */
  moodle: '/moodle',
};
