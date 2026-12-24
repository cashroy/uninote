import { Button, EmptyState, IconAlert, IconDownload } from '@uninote/ui';
import { type ReactNode, useEffect, useState } from 'react';
import styles from './viewer.module.css';

/** Instead of a document that cannot be shown. The file itself is always still there to download. */
export function Problem({ title = 'This cannot be shown here', children, onDownload, action }: { title?: string; children: ReactNode; onDownload?: () => void; action?: ReactNode }) {
  return (
    <div className={styles.middle}>
      <EmptyState icon={IconAlert} title={title} action={action ?? (onDownload && <Button variant="primary" icon={IconDownload} onClick={onDownload}>Download</Button>)}>{children}</EmptyState>
    </div>
  );
}

/** Says it is opening, but only when that takes long enough to notice. */
export function Waiting() {
  const [late, setLate] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setLate(true), 400);
    return () => clearTimeout(timer);
  }, []);
  return late ? <p role="status" className={styles.waiting}>Opening</p> : null;
}
