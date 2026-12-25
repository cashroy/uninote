import { Button, Dialog, useToast } from '@uninote/ui';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { paths } from '../../app/paths';
import { useDb, useFiles, useLive } from '../../data';
import { saveBlob } from '../viewer/download';
import { dropSession } from './finish';
import styles from './recorder.module.css';
import { recorderService } from './service';
import { secondsOf, type Session, SessionStore } from './sessions';
import { lengthText } from './words';

const RECENT = 6 * 3_600_000;

/** A recording that was cut short, by a crash, a flat battery or a closed tab. It asks again next time when it is put off. */
export function Leftovers({ session, onDone }: { session: Session; onDone: () => void }) {
  const db = useDb();
  const files = useFiles();
  const service = recorderService(db, files);
  const navigate = useNavigate();
  const toast = useToast();
  const [state, setState] = useState<'asking' | 'working' | 'failed' | 'copied'>('asking');
  const paper = useLive((db) => db.papers.get(session.paperId), [session.paperId]);
  const keep = async () => {
    setState('working');
    try {
      const itemId = await service.rescue(session);
      onDone();
      if (itemId) void navigate(paths.item({ id: itemId }));
      else toast({ text: 'There was no sound in it' });
    } catch (error) {
      console.warn(error);
      setState('failed');
    }
  };
  const copy = async () => {
    const { join } = await import('./media');
    const parts = await new SessionStore(db).read(session);
    const made = await join(parts).catch(() => null);
    saveBlob(new Blob([made?.blob ?? parts[0]!], { type: 'application/octet-stream' }), `${session.title}.${made?.ending ?? 'webm'}`);
    setState('copied');
  };
  const when = new Date(session.startedAt).toLocaleString(undefined, { weekday: 'long', hour: 'numeric', minute: '2-digit' });
  const failed = state === 'failed' || state === 'copied';
  return (
    <Dialog
      open onClose={onDone} title={failed ? 'It could not be saved yet' : 'A recording was cut short'}
      footer={failed ? (
        <>
          {state === 'copied' && <Button onClick={() => void dropSession(db, session).then(onDone)}>Remove it from UniNote</Button>}
          <Button onClick={() => void copy()}>Download a copy</Button>
          <Button variant="primary" onClick={() => void keep()}>Try again</Button>
        </>
      ) : (
        <>
          {Date.now() - session.startedAt < RECENT && (
            <Button
              disabled={state === 'working'}
              onClick={() => {
                onDone();
                void service.start(session);
                void navigate(paths.record);
              }}
            >
              Carry on recording
            </Button>
          )}
          <Button variant="primary" disabled={state === 'working'} onClick={() => void keep()} data-autofocus>{state === 'working' ? 'Saving' : 'Keep it'}</Button>
        </>
      )}
    >
      <div className={styles.words}>
        {failed
          ? <p>This device may be full. Nothing is lost: it stays here until it is saved. Free some space and try again, or download a copy.</p>
          : <p><strong>{session.title}</strong>{paper ? ` in ${paper.name}` : ''}, {when}. UniNote closed before it was finished, and {lengthText(secondsOf(session))} of it is safe.</p>}
      </div>
    </Dialog>
  );
}
