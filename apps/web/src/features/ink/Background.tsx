import { useEffect } from 'react';
import { useDb } from '../../data';

/** Now and then, tells the other devices that this one is in step, and frees the ink of handwriting that was deleted long ago. */
export default function Background() {
  const db = useDb();
  useEffect(() => {
    // Well after opening, when sync has had time to say what happened elsewhere.
    const look = () => void import('./purge').then(async ({ checkIn, purgeInk }) => {
      await checkIn(db);
      await purgeInk(db);
    }).catch((e) => console.warn('Old ink could not be freed.', e));
    const first = setTimeout(look, 3 * 60_000);
    // An installed app can stay open for weeks.
    const daily = setInterval(look, 12 * 3_600_000);
    return () => {
      clearTimeout(first);
      clearInterval(daily);
    };
  }, [db]);
  return null;
}
