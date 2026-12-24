import type { SourceRef } from '@uninote/core';
import { Link } from 'react-router';
import { paths } from '../../app/paths';
import { useDb, useLive } from '../../data';
import { placeWords } from '../search/place';
import { readMeta } from '../search/text/store';
import styles from './make.module.css';

/** Where a card or question came from. Nothing when that is gone. */
export function SourceLink({ source }: { source: SourceRef | null }) {
  const local = useDb();
  const itemId = source?.itemId;
  const found = useLive(async (db) => {
    const item = itemId && (await db.items.get(itemId));
    return item ? { item, unit: item.recordingId ? 'time' : (item.fileId && (await readMeta(local, item.fileId))?.unit) || 'part' } : null;
  }, [itemId, local]);
  if (!source || !found) return null;
  const { item, unit } = found;
  return <Link className={styles.source} to={paths.item(item, source.page ?? undefined)}>{item.title}{source.page ? `, ${placeWords(unit, source.page)}` : ''}</Link>;
}
