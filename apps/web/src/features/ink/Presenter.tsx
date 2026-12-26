import { Button, IconBack, IconButton, IconClose, IconNext, IconPointer } from '@uninote/ui';
import { useEffect } from 'react';
import styles from './ink.module.css';
import { type BoardStore, useBoard } from './store';

/** One page at a time, as large as it fits, with a pointer. */
export function Presenter({ store, laser, onLaser, onEnd }: { store: BoardStore; laser: boolean; onLaser: (on: boolean) => void; onEnd: () => void }) {
  const page = useBoard(store, (b) => b.current, 0);
  const total = useBoard(store, (b) => b.pageCount, 1);
  const go = (to: number) => store.board?.fitPage(Math.min(total - 1, Math.max(0, to)));
  useEffect(() => {
    const board = store.board;
    const at = board?.current ?? 0;
    const fit = () => board?.fitPage(board.current);
    // After the window has grown.
    const timer = setTimeout(() => board?.fitPage(at), 60);
    addEventListener('resize', fit);
    return () => {
      clearTimeout(timer);
      removeEventListener('resize', fit);
      board?.zoomFit();
      board?.goTo(board.current);
    };
  }, [store]);
  useEffect(() => {
    // Asking may be refused, and an iPhone cannot. The page still fills the window.
    void document.documentElement.requestFullscreen?.().catch(() => undefined);
    const left = () => !document.fullscreenElement && onEnd();
    document.addEventListener('fullscreenchange', left);
    return () => {
      document.removeEventListener('fullscreenchange', left);
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
    };
    // Once, when presenting starts.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const by = { ArrowRight: 1, ArrowDown: 1, PageDown: 1, ' ': 1, ArrowLeft: -1, ArrowUp: -1, PageUp: -1 }[e.key];
      if (by) {
        e.preventDefault();
        go(page + by);
      } else if (e.key === 'Escape') onEnd();
    };
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  });
  return (
    <div role="toolbar" aria-label="Presenting" className={styles.presenter}>
      <IconButton icon={IconBack} label="Previous page" disabled={page === 0} onClick={() => go(page - 1)} />
      <span>{page + 1} of {total}</span>
      <IconButton icon={IconNext} label="Next page" disabled={page >= total - 1} onClick={() => go(page + 1)} />
      <IconButton icon={IconPointer} label="Laser pointer" aria-pressed={laser} onClick={() => onLaser(!laser)} />
      <Button size="sm" icon={IconClose} onClick={onEnd}>Stop presenting</Button>
    </div>
  );
}
