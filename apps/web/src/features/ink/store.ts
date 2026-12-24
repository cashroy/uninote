import type { Board } from '@uninote/ink';
import { useSyncExternalStore } from 'react';

/** Lets components follow the board, which lives outside React. Told at most once a frame. */
export class BoardStore {
  board: Board | null = null;
  tick = 0;
  private readonly listeners = new Set<() => void>();
  private frame = 0;
  set(board: Board | null) {
    this.board = board;
    this.bump();
  }
  bump = () => {
    this.frame ||= requestAnimationFrame(() => {
      this.frame = 0;
      this.tick++;
      for (const l of this.listeners) l();
    });
  };
  subscribe = (l: () => void) => {
    this.listeners.add(l);
    return () => void this.listeners.delete(l);
  };
}

/** One value from the board. Must be a plain value, so that nothing draws again unless it changes. */
export const useBoard = <T extends string | number | boolean>(store: BoardStore, read: (b: Board) => T, before: T): T =>
  useSyncExternalStore(store.subscribe, () => (store.board ? read(store.board) : before));
/** Draw again on every change, for things that move with the page. `needed` says whether there is anything to move. */
export function useFollow(store: BoardStore, needed: (b: Board) => boolean = () => true): Board | null {
  useSyncExternalStore(store.subscribe, () => (store.board && needed(store.board) ? store.tick : -1));
  return store.board;
}
