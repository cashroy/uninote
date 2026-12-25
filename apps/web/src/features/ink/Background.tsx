import { useEffect } from 'react';
import { useDb } from '../../data';

/** Now and then, frees the ink of handwriting that was deleted long ago. */
export default function Background() {
  const db = useDb();
  useEffect(() => {
    // Well after opening, when sync has had time to say what happened elsewhere.
    const timer = setTimeout(() => void import('./purge').then(({ purgeInk }) => purgeInk(db)).catch((e) => console.warn('Old ink could not be freed.', e)), 3 * 60_000);
    return () => clearTimeout(timer);
  }, [db]);
  return null;
}
