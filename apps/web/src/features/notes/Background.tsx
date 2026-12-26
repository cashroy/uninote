import { useEffect } from 'react';
import { useDb } from '../../data';
import { recoverDrafts } from './save';

/** Saves what was typed just before the app was last closed, even if that note is not opened again. */
export default function Background() {
  const db = useDb();
  useEffect(() => void recoverDrafts(db), [db]);
  return null;
}
