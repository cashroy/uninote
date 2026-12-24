import { hlcTime, type Note } from '@uninote/core';
import { Button, SegmentedControl, useToast } from '@uninote/ui';
import { useEffect, useRef, useState } from 'react';
import { useDb } from '../../data';
import { MarkdownView } from './MarkdownView';
import styles from './notes.module.css';
import { conflicts } from './save';

const when = (note: Note) => hlcTime(note.updatedAt).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

/** Both versions beside each other, with what differs marked. On a phone, one at a time. */
export function ConflictView({ note, copy, onDone }: { note: Note; copy: Note; onDone: () => void }) {
  const db = useDb();
  const toast = useToast();
  const [side, setSide] = useState<'mine' | 'other'>('mine');
  const [ready, setReady] = useState(0);
  const area = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const [a, b] = [...(area.current?.querySelectorAll('.note-text') ?? [])];
    if (!a || !b) return;
    const texts = (el: Element) => new Set([...el.children].map((c) => c.textContent));
    const [inA, inB] = [texts(a), texts(b)];
    for (const c of a.children) c.classList.toggle('differs', !inB.has(c.textContent));
    for (const c of b.children) c.classList.toggle('differs', !inA.has(c.textContent));
  }, [ready, note.body, copy.body]);

  const settle = async (text: string, work: Promise<() => Promise<unknown>>) => {
    const undo = await work;
    toast({ text, undo });
    onDone();
  };
  const version = (which: 'mine' | 'other', title: string, n: Note) => (
    <section data-shown={side === which || undefined} aria-label={title}>
      <header><h2>{title}</h2><span>{when(n)}</span></header>
      {n.body.trim() ? <MarkdownView body={n.body} onReady={() => setReady((r) => r + 1)} /> : <p>This version is empty.</p>}
    </section>
  );
  return (
    <div className={styles.versions}>
      <div className={styles.which}>
        <SegmentedControl label="Version" wide value={side} onChange={setSide} options={[{ value: 'mine', label: 'This version' }, { value: 'other', label: 'Other version' }]} />
      </div>
      <div ref={area} className={styles.pair}>
        {version('mine', 'This version', note)}
        {version('other', 'Other version', copy)}
      </div>
      <div className={styles.choices}>
        <Button onClick={() => void settle('Kept this version', conflicts.keepMine(db, copy))}>Keep this one</Button>
        <Button onClick={() => void settle('Kept the other version', conflicts.keepOther(db, note, copy))}>Keep the other</Button>
        <Button variant="primary" onClick={() => void settle('Kept both. The other is now its own note.', conflicts.keepBoth(db, note, copy))}>Keep both</Button>
      </div>
    </div>
  );
}
