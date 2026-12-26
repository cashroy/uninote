import type { Paper } from '@uninote/core';
import { IconBack, IconButton } from '@uninote/ui';
import { type ReactNode, useCallback, useEffect } from 'react';
import { useNavigate } from 'react-router';
import { paths } from '../../app/paths';
import viewer from '../viewer/viewer.module.css';
import styles from './study.module.css';

/** Back to wherever this was opened from, or to the study page when it was opened by its address. */
export function useBack(paper?: Pick<Paper, 'id'> | undefined) {
  const navigate = useNavigate();
  const paperId = paper?.id;
  return useCallback(() => {
    if (((window.history.state as { idx?: number } | null)?.idx ?? 0) > 0) void navigate(-1);
    else void navigate(paperId ? paths.paper(paperId, 'study') : paths.study, { replace: true });
  }, [navigate, paperId]);
}

/** Pressed somewhere that a letter or a space should do something else. */
export const isBusy = (e: KeyboardEvent): boolean =>
  e.defaultPrevented || e.altKey || !!document.querySelector('dialog[open], [role=menu]') || !!(e.target as Element | null)?.closest?.('input, textarea, select, [contenteditable="true"]');

/** The whole window for one thing: a line on top, what it is about, and buttons within reach of a thumb. */
export function StudyWindow({ title, detail, tools, footer, onBack, children }: { title: string; detail?: ReactNode; tools?: ReactNode; footer?: ReactNode; onBack: () => void; children: ReactNode }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || isBusy(e)) return;
      e.preventDefault();
      onBack();
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [onBack]);
  return (
    <div className={viewer.window}>
      <title>{`${title} · UniNote`}</title>
      <header className={viewer.top}>
        <IconButton icon={IconBack} label="Stop and go back" keys="esc" onClick={onBack} />
        <div className={viewer.name}><h1>{title}</h1>{detail && <p>{detail}</p>}</div>
        {tools}
      </header>
      <div className={styles.scroll}>{children}</div>
      {footer && <div className={styles.footer}>{footer}</div>}
    </div>
  );
}
