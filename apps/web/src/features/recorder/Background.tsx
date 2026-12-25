import { useToast } from '@uninote/ui';
import { useEffect, useState } from 'react';
import { matchPath, useLocation, useNavigate } from 'react-router';
import { ROUTES } from '../../app/features';
import { paths } from '../../app/paths';
import { useDb, useFiles } from '../../data';
import { Indicator } from './Indicator';
import { Leftovers } from './Leftovers';
import styles from './recorder.module.css';
import { recorderService } from './service';
import type { Session } from './sessions';
import { startTranscripts } from './transcripts';

/** Put off until the app is opened again. */
const later = new Set<string>();

/** Shows the recording on screens without a header, offers what a crash left behind, and makes transcripts. */
export default function Background() {
  const db = useDb();
  const files = useFiles();
  const service = recorderService(db, files);
  const toast = useToast();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [found, setFound] = useState<Session[]>([]);

  useEffect(() => {
    startTranscripts(db, files);
    return service.onFinish((itemId) => {
      if (location.pathname.endsWith(paths.record)) return;
      toast(itemId ? { text: 'Recording saved', action: { label: 'Open', run: () => void navigate(paths.item({ id: itemId })) } } : { text: 'Nothing was recorded, so nothing was saved' });
    });
  }, [db, files, service, toast, navigate]);
  useEffect(() => {
    // Another window may also have been closed while it was recording.
    const look = () => document.visibilityState === 'visible' && void service.leftovers().then(setFound).catch(console.warn);
    look();
    document.addEventListener('visibilitychange', look);
    return () => document.removeEventListener('visibilitychange', look);
  }, [service]);

  if (pathname === paths.record) return null;
  const left = found.find((s) => !later.has(s.id));
  const alone = ROUTES.some((r) => r.fullWindow && matchPath(`/${r.path}`, pathname));
  return (
    <>
      <div className={alone ? styles.always : styles.onPhone}><Indicator floating /></div>
      {left && (
        <Leftovers
          key={left.id} session={left}
          onDone={() => {
            later.add(left.id);
            setFound(found.filter((s) => s !== left));
          }}
        />
      )}
    </>
  );
}
