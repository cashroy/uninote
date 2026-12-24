import type { Item } from '@uninote/core';
import { Button, Dialog, Progress } from '@uninote/ui';
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { paths } from '../../app/paths';
import { useDb, useFiles } from '../../data';
import { AiGate } from '../ask/AiGate';
import { useAi } from '../ask/useAi';
import { newNote } from '../notes/save';
import styles from './capture.module.css';
import { type PictureItem, typeOut } from './photos';
import { Thumb } from './Thumb';

/** Types out the words in photos that are already kept. `justSaved` is the last step of a scan. */
export function ReadPhotos({ from, justSaved, onClose }: { from: PictureItem; justSaved?: boolean; onClose: () => void }) {
  const navigate = useNavigate();
  const leave = () => {
    onClose();
    if (justSaved) void navigate(paths.item(from.item));
  };
  const [busy, setBusy] = useState(false);
  return (
    <Dialog open onClose={leave} title="Type out the words" {...(busy ? {} : { footer: <Button onClick={leave}>{justSaved ? 'Not now' : 'Cancel'}</Button> })}>
      <div className={styles.form}>
        {justSaved && <p role="status">{from.pictures.length === 1 ? 'Your photo is saved.' : `Your ${from.pictures.length} photos are saved.`} AI can type out the words under {from.pictures.length === 1 ? 'it' : 'each one'}, for you to check.</p>}
        <AiGate onLeave={onClose}>
          <Pick from={from} busy={busy} setBusy={setBusy} onDone={(item) => {
            onClose();
            void navigate(paths.item(item));
          }} />
        </AiGate>
      </div>
    </Dialog>
  );
}

function Pick({ from, busy, setBusy, onDone }: { from: PictureItem; busy: boolean; setBusy: (busy: boolean) => void; onDone: (item: Pick<Item, 'id'>) => void }) {
  const db = useDb();
  const files = useFiles();
  const { ai } = useAi();
  const [left, setLeft] = useState(from.pictures);
  const [chosen, setChosen] = useState<ReadonlySet<string>>(() => new Set(from.pictures.filter((p) => !p.typed).map((p) => p.fileId)));
  const [progress, setProgress] = useState(0);
  const [problem, setProblem] = useState<string | null>(null);
  const stop = useRef<AbortController | null>(null);
  /** The note the words go in. For a picture on its own, one is made the first time. */
  const note = useRef(from.noteId ? { id: from.noteId, item: from.item as Pick<Item, 'id'> } : null);
  useEffect(() => () => stop.current?.abort(), []);
  const pictures = left.filter((p) => chosen.has(p.fileId)).map((p) => p.fileId);

  const start = async () => {
    if (!pictures.length || busy) return;
    const control = (stop.current = new AbortController());
    setBusy(true);
    setProblem(null);
    if (!note.current) {
      const { paperId, week, title } = from.item;
      const id = await newNote(db, { paperId, week, title, body: from.pictures.map((p) => `![${title.replace(/[[\]\\]/g, ' ')}](uninote:files/${p.fileId})`).join('\n\n') });
      note.current = { id: (await db.items.get(id))!.noteId!, item: { id } };
    }
    const result = await typeOut({ db, files, ai, noteId: note.current.id, pictures, signal: control.signal, onProgress: setProgress });
    setBusy(false);
    if (!result.problem) return onDone(note.current.item);
    setLeft((was) => was.filter((p) => !result.done.includes(p.fileId)));
    setProblem(result.done.length ? `${result.done.length} of ${pictures.length} typed out. ${result.problem}` : result.problem);
  };

  if (busy) {
    return (
      <div className={styles.form}>
        <Progress label={pictures.length > 1 ? `Reading photo ${progress + 1} of ${pictures.length}` : 'Reading the photo'} />
        <div><Button onClick={() => stop.current?.abort()}>Stop</Button></div>
      </div>
    );
  }
  return (
    <>
      <div role="alert">{problem && <p className={styles.problem}>{problem}</p>}</div>
      {left.length > 1 && (
        <ul className={styles.thumbs}>
          {left.map((p, i) => (
            <li key={p.fileId}>
              <label className={styles.choose}>
                <Thumb fileId={p.fileId} alt={`Photo ${i + 1}`} />
                <input
                  type="checkbox" checked={chosen.has(p.fileId)}
                  onChange={() => setChosen((was) => (was.has(p.fileId) ? new Set([...was].filter((x) => x !== p.fileId)) : new Set([...was, p.fileId])))}
                />
              </label>
            </li>
          ))}
        </ul>
      )}
      <div className={styles.buttons}>
        {!!note.current && problem && <Button onClick={() => onDone(note.current!.item)}>Open the note</Button>}
        <Button variant="primary" disabled={!pictures.length} onClick={() => void start()}>{problem ? 'Try again' : pictures.length > 1 ? `Type out ${pictures.length} photos` : 'Type out the words'}</Button>
      </div>
    </>
  );
}
