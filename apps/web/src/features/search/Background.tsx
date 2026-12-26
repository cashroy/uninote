import { useEffect } from 'react';
import { useDb, useFiles } from '../../data';
import { warmUp } from './client';
import { startReading } from './text/runner';

/** Reads new files and keeps the search index up to date while the app is open. */
export default function Background() {
  const db = useDb();
  const files = useFiles();
  useEffect(() => {
    // After the first screen is drawn, so it never slows the app opening.
    const timer = setTimeout(() => {
      startReading(db, files);
      warmUp();
    }, 1200);
    return () => clearTimeout(timer);
  }, [db, files]);
  return null;
}
