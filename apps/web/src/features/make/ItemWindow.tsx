import type { Item } from '@uninote/core';
import { IconBack, IconButton, IconMore, Menu } from '@uninote/ui';
import { type ReactNode, useCallback, useEffect } from 'react';
import { useNavigate } from 'react-router';
import { paths } from '../../app/paths';
import { useLibrary, useLive } from '../../data';
import { placeLabel } from '../papers/kinds';
import { useItemMenu } from '../papers/useItemMenu';
import viewer from '../viewer/viewer.module.css';
import styles from './make.module.css';

/** The frame around flashcards and practice questions, the same as for a document. */
export function ItemWindow({ item, count, children }: { item: Item; count: string; children: ReactNode }) {
  const navigate = useNavigate();
  const { papers } = useLibrary();
  const paper = useLive((db) => db.papers.get(item.paperId), [item.paperId]) ?? papers.find((p) => p.id === item.paperId);
  const back = useCallback(() => {
    if (((window.history.state as { idx?: number } | null)?.idx ?? 0) > 0) void navigate(-1);
    else void navigate(paths.paper(item.paperId), { replace: true });
  }, [navigate, item.paperId]);
  const menu = useItemMenu(item, { onDeleted: back });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || document.querySelector('dialog[open], [role=menu]')) return;
      e.preventDefault();
      back();
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [back]);
  return (
    <div className={viewer.window}>
      <title>{`${item.title} · UniNote`}</title>
      <header className={viewer.top}>
        <IconButton icon={IconBack} label={`Back to ${paper?.name ?? 'Today'}`} keys="esc" onClick={back} />
        <div className={viewer.name}><h1>{item.title}</h1><p>{[paper?.name, placeLabel(item), count].filter(Boolean).join(' · ')}</p></div>
        <Menu label={item.title} items={menu.items}><IconButton icon={IconMore} label="More" /></Menu>
      </header>
      <div className={styles.scroll}><div className={styles.page}>{children}</div></div>
      {menu.dialogs}
    </div>
  );
}
