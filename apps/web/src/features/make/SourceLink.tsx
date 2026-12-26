import type { SourceRef } from '@uninote/core';
import { Link } from 'react-router';
import { paths } from '../../app/paths';
import { useDb, useLive } from '../../data';
import { readInkPages } from '../ink/words';
import { placeWords } from '../search/place';
import { readMeta } from '../search/text/store';
import styles from './make.module.css';

/** Where a card or question came from. Nothing when that is gone. */
export function SourceLink({ source }: { source: SourceRef | null }) {
  const local = useDb();
  const { itemId, inkPage } = source ?? {};
  const found = useLive(async (db) => {
    const item = itemId && (await db.items.get(itemId));
    if (!item) return null;
    // A handwritten page is found by its id, because pages move.
    const at = inkPage ? (await readInkPages(db, item.notebookId ?? `${item.id}-ink`)).findIndex((p) => p.id === inkPage) : -1;
    const unit = item.recordingId ? 'time' : item.notebookId ? 'page' : (item.fileId && (await readMeta(local, item.fileId))?.unit) || 'part';
    return { item, unit, own: at < 0 ? null : { id: inkPage!, page: item.notebookId ? at + 1 : null } };
  }, [itemId, inkPage, local]);
  if (!source || !found) return null;
  const { item, unit, own } = found;
  if (own) return <Link className={styles.source} to={paths.write(item, { at: own.id })}>{item.title}, {own.page ? placeWords(unit, own.page) : 'your own page'}</Link>;
  return <Link className={styles.source} to={paths.item(item, source.page ?? undefined)}>{item.title}{source.page ? `, ${placeWords(unit, source.page)}` : ''}</Link>;
}
