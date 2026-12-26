import type { FileRecord, Item } from '@uninote/core';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import { paths } from '../../app/paths';
import { useFiles } from '../../data';
import { type DocumentPages, LockedDocument, openPages } from '../viewer/pages';
import { Password } from '../viewer/Password';
import { Problem, Waiting } from '../viewer/Problem';
import { blankNotebook, DocumentContext, layPages, notebookIdOf, written } from './document';
import { Editor } from './NotebookPage';
import styles from './ink.module.css';
import { WithPrefs } from './prefs';
import { useStoredPages } from './useNotebook';

/** Writing on a PDF or slides. The same editor as a notebook, with the document's pages in place of paper. */
export default function DocumentPage({ item, file }: { item: Item; file: FileRecord }) {
  const files = useFiles();
  const navigate = useNavigate();
  const [open, setOpen] = useState<{ blob: Blob; pages: DocumentPages } | null>(null);
  const [ask, setAsk] = useState<{ wrong: boolean; reply: (password: string | null) => void } | null>(null);
  const [broken, setBroken] = useState(false);
  const read = useCallback((page?: number) => void navigate(paths.item(item, page), { replace: true }), [navigate, item]);
  const { id } = file;
  const itemId = item.id;
  useEffect(() => {
    let stopped = false;
    let pages: DocumentPages | undefined;
    void (async () => {
      const blob = await files.open(file).catch(() => undefined);
      if (stopped) return;
      // Reading says why the file is not here, and waits for it.
      if (!blob) return read();
      const made = await openPages(blob, file, (wrong) => new Promise((reply) => !stopped && setAsk({ wrong, reply })));
      if (stopped) return made.close();
      pages = made;
      setOpen({ blob, pages: made });
    })().catch((error) => {
      if (stopped || error instanceof LockedDocument) return;
      console.warn('This document could not be opened for writing.', error);
      setBroken(true);
    });
    return () => {
      stopped = true;
      pages?.close();
      setOpen(null);
    };
    // The file never changes under one id, though its record can.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [files, id]);

  const stored = useStoredPages(notebookIdOf(itemId));
  const doc = useMemo(() => open && written(itemId, open.blob, open.pages), [open, itemId]);
  const pages = useMemo(() => open && stored && layPages(itemId, open.pages.sizes, stored.pages), [open, stored, itemId]);
  const notebook = useMemo(() => stored && (stored.notebook ?? blankNotebook(item)), [stored, item]);
  if (broken) return <div className={styles.opening}><Problem>It may be damaged. Go back to read it, or download it from there.</Problem></div>;
  if (ask) {
    return (
      <div className={styles.opening}>
        <Password
          wrong={ask.wrong}
          onPassword={(password) => {
            setAsk(null);
            ask.reply(password);
          }}
        />
      </div>
    );
  }
  if (!doc || !pages || !notebook) return <div className={styles.opening}><Waiting /></div>;
  return (
    <DocumentContext.Provider value={doc}>
      <WithPrefs><Editor item={item} notebook={notebook} pages={pages} onRead={read} /></WithPrefs>
    </DocumentContext.Provider>
  );
}
