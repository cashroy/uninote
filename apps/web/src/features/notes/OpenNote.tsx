import type { Item, Note } from '@uninote/core';
import { Button, cx } from '@uninote/ui';
import { type RefObject, useEffect, useMemo, useRef, useState } from 'react';
import { useDb, useLive } from '../../data';
import { ConflictView } from './ConflictView';
import { Editor, type EditorHandle } from './Editor';
import styles from './notes.module.css';
import { closed, nameFrom, NoteSaver, opened, recoverDrafts, type SaveState } from './save';

/** A note, ready to write in: its title, the editor, and what to do if it was edited in two places. */
export function OpenNote({ noteId, item, compact, onReady, onState }: {
  noteId: string;
  item: Item;
  compact?: boolean;
  onReady?: () => void;
  onState?: (state: SaveState) => void;
}) {
  const db = useDb();
  const [recovered, setRecovered] = useState(false);
  useEffect(() => void recoverDrafts(db).then(() => setRecovered(true)), [db]);
  const found = useLive(async (db) => {
    const [note, copies] = await Promise.all([db.notes.get(noteId), db.notes.list({ where: { conflictOf: noteId } })]);
    return { note, copies };
  }, [noteId]);
  const [comparing, setComparing] = useState(false);
  if (!recovered || !found?.note) return null;
  const { note, copies } = found;
  const copy = copies[0];
  return (
    <>
      {copy && (
        <div className={cx(styles.conflict, compact && styles.compact)} role="status">
          <p><strong>This note was edited in two places at once.</strong> Both versions are safe.</p>
          <Button size="sm" onClick={() => setComparing(!comparing)}>{comparing ? 'Back to the note' : 'Compare'}</Button>
        </div>
      )}
      {copy && comparing
        ? <ConflictView note={note} copy={copy} onDone={() => setComparing(false)} />
        : <Writing key={note.id} note={note} item={item} compact={compact} onReady={onReady} onState={onState} />}
    </>
  );
}

function Writing({ note, item, compact, onReady, onState }: {
  note: Note;
  item: Item;
  compact: boolean | undefined;
  onReady: (() => void) | undefined;
  onState: ((state: SaveState) => void) | undefined;
}) {
  const db = useDb();
  const editor = useRef<EditorHandle>(null);
  const report = useRef(onState);
  report.current = onState;
  const [failed, setFailed] = useState(false);
  // Made once for each note that is opened. Later versions of `note` come in through `accept`.
  const first = useRef(note);
  const saver = useMemo(
    () => new NoteSaver(db, first.current, (state) => {
      setFailed(state === 'failed');
      report.current?.(state);
    }),
    [db],
  );
  // A name taken from the first words is not a title someone wrote.
  const [title, setTitle] = useState(note.title);
  const typing = useRef(false);

  useEffect(() => {
    if (!typing.current) setTitle(note.title);
    if (saver.accept(note)) editor.current?.replace(note.body);
  }, [saver, note]);

  useEffect(() => {
    const leave = () => saver.leave();
    const onHide = () => document.visibilityState === 'hidden' && leave();
    opened(note.id);
    addEventListener('pagehide', leave);
    addEventListener('beforeunload', leave);
    document.addEventListener('visibilitychange', onHide);
    return () => {
      removeEventListener('pagehide', leave);
      removeEventListener('beforeunload', leave);
      document.removeEventListener('visibilitychange', onHide);
      leave();
      closed(db, note.id, item.id);
    };
  }, [saver, db, note.id, item.id]);

  return (
    <div className={cx(styles.writing, compact && styles.compact)}>
      {failed && <p role="alert" className={styles.failed}><strong>Not saved yet.</strong> The device may be full. Your words are still here, and UniNote keeps trying.</p>}
      <TitleBox
        value={title} placeholder={nameFrom('', note.body)} startHere={!note.title && !note.body && !compact}
        onChange={(next) => {
          typing.current = true;
          setTitle(next);
          saver.rename(next);
        }}
        onBlur={() => (typing.current = false)} onDone={() => editor.current?.focus()}
      />
      <Editor ref={editor as RefObject<EditorHandle | null>} body={note.body} label="Note" paperId={item.paperId} compact={compact} onChange={(read) => saver.change(read)} onReady={onReady} />
    </div>
  );
}

/** A title that wraps instead of hiding its end. */
function TitleBox({ value, placeholder, startHere, onChange, onBlur, onDone }: {
  value: string;
  placeholder: string;
  startHere: boolean;
  onChange: (value: string) => void;
  onBlur: () => void;
  onDone: () => void;
}) {
  const box = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const el = box.current;
    // Newer browsers do this by themselves: see field-sizing in the styles.
    if (!el || CSS.supports('field-sizing', 'content')) return;
    const fit = () => {
      el.style.height = 'auto';
      el.style.height = `${el.scrollHeight}px`;
    };
    // Turning the device, split view and a font that arrives late all change where the lines break.
    const sizes = new ResizeObserver(fit);
    sizes.observe(el.parentElement!);
    void document.fonts.ready.then(fit);
    return () => sizes.disconnect();
  }, [value]);
  const start = useRef(startHere);
  useEffect(() => {
    if (start.current) box.current?.focus();
  }, []);
  return (
    <textarea
      ref={box} rows={1} className={styles.title} aria-label="Title" placeholder={placeholder} value={value} maxLength={200}
      onChange={(e) => onChange(e.target.value.replace(/\n/g, ' '))} onBlur={onBlur}
      onKeyDown={(e) => {
        if ((e.key !== 'Enter' && e.key !== 'ArrowDown') || e.nativeEvent.isComposing) return;
        e.preventDefault();
        onDone();
      }}
    />
  );
}
