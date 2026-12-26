import { cx } from '@uninote/ui';
import { type ReactNode, useEffect } from 'react';
import styles from './Page.module.css';

/** The frame every screen sits in: title, optional line under it, controls on the right, then content. */
export function Page({ title, heading, detail, actions, narrow, children }: {
  /** Names the page, in the window title too. */
  title: string;
  /** Replaces the plain title when it needs more than text. Must contain the `h1`. */
  heading?: ReactNode;
  detail?: ReactNode;
  actions?: ReactNode;
  /** For reading and forms. */
  narrow?: boolean;
  children?: ReactNode;
}) {
  usePageTitle(title);
  return (
    <div className={cx(styles.page, narrow && styles.narrow)}>
      <header className={styles.head}>
        <div className={styles.titles}>
          {heading ?? <h1>{title}</h1>}
          {detail && <div className={styles.detail}>{detail}</div>}
        </div>
        {actions && <div className={styles.actions}>{actions}</div>}
      </header>
      {children}
    </div>
  );
}

export function usePageTitle(title: string) {
  useEffect(() => {
    document.title = title === 'UniNote' ? title : `${title} · UniNote`;
  }, [title]);
}
