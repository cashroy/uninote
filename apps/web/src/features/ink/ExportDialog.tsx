import type { InkPage } from '@uninote/core';
import { Button, Dialog, Progress } from '@uninote/ui';
import { useEffect, useRef, useState } from 'react';
import { useDb, useFiles } from '../../data';
import { exportPdf, fileName, giveFile } from './exportPdf';
import styles from './ink.module.css';

/** Makes the PDF, then waits for a press: Safari only shares or saves right after one. */
export function ExportDialog({ pages, title, endless, hidden, onClose }: { pages: InkPage[]; title: string; endless: boolean; hidden: readonly boolean[]; onClose: () => void }) {
  const db = useDb();
  const files = useFiles();
  const [done, setDone] = useState(0);
  const [blob, setBlob] = useState<Blob | null>(null);
  const [missing, setMissing] = useState(0);
  const [failed, setFailed] = useState(false);
  const start = useRef({ pages, title, endless, hidden });
  useEffect(() => {
    const stop = new AbortController();
    const { pages, title, ...rest } = start.current;
    exportPdf(db, files, pages, title, { ...rest, progress: (d) => !stop.signal.aborted && setDone(d), signal: stop.signal }).then(
      (made) => {
        if (stop.signal.aborted) return;
        setMissing(made.missing);
        setBlob(made.blob);
      },
      (error) => {
        if (stop.signal.aborted) return;
        console.warn('The PDF could not be made.', error);
        setFailed(true);
      },
    );
    return () => stop.abort();
  }, [db, files]);
  return (
    <Dialog
      open onClose={onClose} title="Export to PDF"
      footer={<><Button onClick={onClose}>{blob ? 'Done' : 'Cancel'}</Button><Button variant="primary" disabled={!blob} onClick={() => blob && void giveFile(blob, fileName(title))}>Save PDF</Button></>}
    >
      {failed ? <p>It could not be made. The device may be short of memory. Close other apps and try again.</p>
        : blob ? <p className={styles.hint}>Ready: {pages.length} {pages.length === 1 ? 'page' : 'pages'}, {blob.size < 1e6 ? `${Math.ceil(blob.size / 1e3)} KB` : `${(blob.size / 1e6).toFixed(1)} MB`}.{hidden.some(Boolean) && ' Hidden layers are left out.'} Tape stays on.
          {missing > 0 && ` ${missing === 1 ? 'One picture is' : `${missing} pictures are`} missing, because ${missing === 1 ? 'it is' : 'they are'} not on this device. Connect to the internet and export again.`}</p>
        : <Progress label="Making the PDF" value={done} />}
    </Dialog>
  );
}
