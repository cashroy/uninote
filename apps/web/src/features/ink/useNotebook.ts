import type { Item } from '@uninote/core';
import { rescuePages } from '@uninote/ink';
import { useToast } from '@uninote/ui';
import { useEffect, useMemo } from 'react';
import { useDb, useLive } from '../../data';
import { listPages } from './notebooks';

/** A notebook and its pages in order, kept up to date. Null when it is missing. */
export function useNotebook(item: Item) {
  const found = useStoredPages(item.notebookId ?? '');
  return useMemo(() => found && (found.notebook ? { notebook: found.notebook, pages: found.pages } : null), [found]);
}

/** The same for one that may not have been made yet, as with a document nobody has written on. */
export function useStoredPages(id: string) {
  const db = useDb();
  const toast = useToast();
  useEffect(() => {
    // Pages deleted here while another device was still writing on them come back, so nothing written is lost.
    const look = () => void rescuePages(db, id).then((back) => {
      if (back.length) toast({ text: `${back.length === 1 ? 'A deleted page' : `${back.length} deleted pages`} came back, because it was written on somewhere else` });
    }).catch((e) => console.warn('Deleted pages could not be checked.', e));
    look();
    let timer: ReturnType<typeof setTimeout>;
    const stop = db.onChange((tables) => {
      if (!tables.has('inkPages') && !tables.has('inkChunks')) return;
      clearTimeout(timer);
      timer = setTimeout(look, 3000);
    });
    return () => {
      clearTimeout(timer);
      stop();
    };
  }, [db, id, toast]);
  return useLive(async (db) => {
    const [notebook, pages] = await Promise.all([db.notebooks.get(id), listPages(db, id)]);
    return { notebook, pages };
  }, [id]);
}
