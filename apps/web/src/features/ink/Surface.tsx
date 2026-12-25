import type { InkPage, Notebook } from '@uninote/core';
import { Board, type BoardEvents, type HandOptions, PageSession } from '@uninote/ink';
import { cx } from '@uninote/ui';
import { type ReactNode, useEffect, useRef } from 'react';
import { useDb, useFiles } from '../../data';
import { recordingNow } from '../recorder/now';
import { ensurePage, placeName, useDocument } from './document';
import styles from './ink.module.css';
import { PictureBox } from './pictures';
import { type BoardStore, useBoard } from './store';

export interface SurfaceProps {
  notebook: Notebook;
  pages: InkPage[];
  hand: HandOptions;
  fingerDraws: boolean;
  readOnly?: boolean;
  store: BoardStore;
  events: Omit<BoardEvents, 'change'>;
  /** Whether everything is stored. False when saving failed and is being tried again. */
  onSaved: (saved: boolean) => void;
  onPictures?: (box: PictureBox | null) => void;
  /** Drawn over the pages, and moving with them. */
  children?: ReactNode;
  className?: string;
}

/** The pages themselves. Everything about drawing happens in the board, outside React. */
export function Surface({ notebook, pages, hand, fingerDraws, readOnly = false, store, events, onSaved, onPictures, children, className }: SurfaceProps) {
  const db = useDb();
  const files = useFiles();
  const doc = useDocument();
  const host = useRef<HTMLDivElement>(null);
  const latest = useRef({ pages, hand, fingerDraws, readOnly, events, onSaved, onPictures, doc });
  latest.current = { pages, hand, fingerDraws, readOnly, events, onSaved, onPictures, doc };

  useEffect(() => {
    const now = latest.current;
    const pictures = new PictureBox(db, files);
    const failing = new Set<string>();
    const board = new Board(host.current!, {
      pages: now.pages, layout: notebook.layout, hand: now.hand, fingerDraws: now.fingerDraws, readOnly: now.readOnly, pictures: pictures.map,
      ...(now.doc ? { under: now.doc.under } : {}),
      open: async (id) => {
        const { doc: on, pages: all } = latest.current;
        const page = all.find((p) => p.id === id);
        const session = await PageSession.open(db, id, { hearing: recordingNow, ...(on && page ? { before: (tx) => ensurePage(tx, on.itemId, page) } : {}) });
        session.onState = (state, error) => {
          if (state === 'failed') {
            if (error) console.warn('Writing could not be saved. It will be tried again.', error);
            failing.add(id);
          } else if (state === 'saved') failing.delete(id);
          latest.current.onSaved(failing.size === 0);
        };
        pictures.need(session.doc);
        session.doc.onChange(({ remote }) => remote && pictures.need(session.doc));
        return session;
      },
    }, {
      change: store.bump,
      type: (...a) => latest.current.events.type?.(...a),
      link: (a) => latest.current.events.link?.(a),
      refused: (a) => latest.current.events.refused?.(a),
      element: (...a) => latest.current.events.element?.(...a) ?? false,
      failed: (a) => latest.current.events.failed?.(a),
      moved: () => latest.current.events.moved?.(),
    });
    pictures.onArrive = () => board.picturesChanged();
    store.set(board);
    now.onPictures?.(pictures);
    // An iPad gives an app that is being closed only a moment.
    const save = () => void board.flush();
    const hidden = () => document.visibilityState === 'hidden' && save();
    document.addEventListener('visibilitychange', hidden);
    addEventListener('pagehide', save);
    // A picture can reach Drive after the page that shows it.
    const retry = () => pictures.retry();
    addEventListener('online', retry);
    const unwatch = db.onChange((tables) => tables.has('files') && retry());
    return () => {
      document.removeEventListener('visibilitychange', hidden);
      removeEventListener('pagehide', save);
      removeEventListener('online', retry);
      unwatch();
      latest.current.onPictures?.(null);
      store.set(null);
      board.destroy();
      pictures.close();
    };
  }, [db, files, notebook.id, notebook.layout, store, doc?.under]);

  useEffect(() => store.board?.update({ pages }), [store, pages]);
  useEffect(() => store.board?.update({ hand, fingerDraws, readOnly }), [store, hand, fingerDraws, readOnly]);

  const about = useBoard(store, (b) => {
    const page = b.current;
    const count = pages[page] ? b.doc(pages[page].id)?.size : undefined;
    return `${placeName(pages, page, doc)}${count === undefined ? '' : count ? `, ${count} ${count === 1 ? 'mark' : 'marks'}` : ', empty'}`;
  }, 'Pages');
  return (
    // Focusable so that the keyboard can scroll it.
    // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
    <div className={cx(styles.surface, className)} tabIndex={0} role="region" aria-label={about} data-surface>
      <div ref={host} className={styles.host} />
      {children}
    </div>
  );
}
