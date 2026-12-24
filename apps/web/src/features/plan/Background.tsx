import { useEffect } from 'react';
import { useDb, useFiles } from '../../data';
import { accountService } from '../account/service';
import { linkStore, refreshLink } from './calendar/link';

const EVERY = 6 * 3_600_000;

/** Looks at the calendar link again now and then while the app is open. Problems show in Settings, not in the way. */
export default function Background() {
  const db = useDb();
  const files = useFiles();
  useEffect(() => {
    let tried = 0;
    const check = async () => {
      if (document.visibilityState !== 'visible' || !navigator.onLine || Date.now() - tried < 15 * 60_000) return;
      const saved = await linkStore.load(db);
      if (!saved || Date.now() - (saved.checkedAt ?? 0) < EVERY) return;
      tried = Date.now();
      await refreshLink(db, saved.link, accountService(db, files).syncNow).catch(() => undefined);
    };
    const soon = setTimeout(() => void check(), 5_000);
    const timer = setInterval(() => void check(), 10 * 60_000);
    const onShow = () => void check();
    document.addEventListener('visibilitychange', onShow);
    addEventListener('online', onShow);
    return () => {
      clearTimeout(soon);
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onShow);
      removeEventListener('online', onShow);
    };
  }, [db, files]);
  return null;
}
