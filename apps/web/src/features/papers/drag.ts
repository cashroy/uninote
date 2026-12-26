import { type DragEvent, useSyncExternalStore } from 'react';

/** Items being dragged inside the app. The browser hides drag data until the drop, so it is kept here too. */
let dragged: string[] = [];
const listeners = new Set<() => void>();
const set = (ids: string[]) => {
  dragged = ids;
  for (const l of listeners) l();
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};

export const draggedItems = () => dragged;
export const useDragging = () => useSyncExternalStore(subscribe, () => dragged.length > 0);

export const dragSource = (ids: () => string[], label: () => string) => ({
  draggable: true,
  onDragStart: (e: DragEvent) => {
    e.stopPropagation();
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', label());
    // Changing the page during this event makes some browsers cancel the drag.
    const now = ids();
    setTimeout(() => set(now));
  },
  onDragEnd: () => set([]),
});

/** Makes an element accept dragged items. It gets `data-over` while they are above it. */
export const dropTarget = (onDrop: (ids: string[]) => void) => ({
  onDragOver: (e: DragEvent<HTMLElement>) => {
    if (!dragged.length) return;
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = 'move';
    e.currentTarget.dataset.over = '';
  },
  onDragLeave: (e: DragEvent<HTMLElement>) => {
    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) delete e.currentTarget.dataset.over;
  },
  onDrop: (e: DragEvent<HTMLElement>) => {
    delete e.currentTarget.dataset.over;
    if (!dragged.length) return;
    e.preventDefault();
    e.stopPropagation();
    const ids = dragged;
    set([]);
    onDrop(ids);
  },
});

/** The papers along the top belong to the app frame, so dropping on them is handled from here. */
export function watchPaperRow(onDrop: (ids: string[], paperId: string) => void): () => void {
  let over: HTMLElement | null = null;
  const mark = (el: HTMLElement | null) => {
    if (over === el) return;
    over?.removeAttribute('data-item-over');
    el?.setAttribute('data-item-over', '');
    over = el;
  };
  const target = (e: globalThis.DragEvent) => {
    const link = (e.target as Element | null)?.closest?.<HTMLAnchorElement>('header nav a[href*="/papers/"]') ?? null;
    return { link, id: link && /\/papers\/([^/?#]+)/.exec(link.pathname)?.[1] };
  };
  const onOver = (e: globalThis.DragEvent) => {
    if (!dragged.length) return;
    const { link } = target(e);
    mark(link);
    if (link) e.preventDefault();
  };
  const drop = (e: globalThis.DragEvent) => {
    mark(null);
    const { id } = target(e);
    if (!dragged.length || !id) return;
    e.preventDefault();
    const ids = dragged;
    set([]);
    onDrop(ids, id);
  };
  const end = () => mark(null);
  addEventListener('dragover', onOver);
  addEventListener('drop', drop);
  addEventListener('dragend', end);
  return () => {
    removeEventListener('dragover', onOver);
    removeEventListener('drop', drop);
    removeEventListener('dragend', end);
  };
}
