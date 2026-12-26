import type { Card } from '@uninote/core';
import { Button, Dialog, TextArea } from '@uninote/ui';
import { useRef, useState } from 'react';
import { useDb } from '../../data';
import { MarkdownView } from '../notes/MarkdownView';
import { QuickCards } from './QuickCards';
import { type QuickRead, readQuickCards } from './readCards';
import styles from './study.module.css';
import { plural } from './useStudy';

/** Anything that looks different once it is laid out, such as maths. */
const FORMATTED = /[$*_`#|]|^\s*[-\d]/m;

/** Shows how text will look, while it is typed. */
export function Preview({ text }: { text: string }) {
  return FORMATTED.test(text) && text.trim() ? <div className={styles.preview} aria-hidden><MarkdownView body={text} /></div> : null;
}

/** Changes a card, or adds one after another until it is closed. */
export function CardDialog({ card, deckId, position, onClose, onSaved }: { card: Card | null; deckId: string; position: number; onClose: () => void; onSaved?: (card: Card) => void }) {
  const db = useDb();
  const [front, setFront] = useState(card?.front ?? '');
  const [back, setBack] = useState(card?.back ?? '');
  const [tried, setTried] = useState(false);
  const [added, setAdded] = useState(0);
  const first = useRef<HTMLDivElement>(null);
  const save = async () => {
    if (!front.trim() || !back.trim()) return setTried(true);
    const text = { front: front.trim(), back: back.trim() };
    if (card) {
      const saved = await db.cards.update(card.id, text);
      onSaved?.(saved);
      return onClose();
    }
    await db.cards.create({ deckId, position: position + added, ...text });
    setAdded(added + 1);
    setFront('');
    setBack('');
    setTried(false);
    first.current?.querySelector('textarea')?.focus();
  };
  return (
    <Dialog
      open onClose={onClose} title={card ? 'Edit card' : 'Add a card'} onSubmit={() => void save()}
      footer={<><Button onClick={onClose}>{added ? 'Done' : 'Cancel'}</Button><Button type="submit" variant="primary">{card ? 'Save' : 'Add card'}</Button></>}
    >
      <div
        className={styles.form} ref={first} role="presentation"
        onKeyDown={(e) => {
          if (e.key !== 'Enter' || !(e.ctrlKey || e.metaKey)) return;
          e.preventDefault();
          void save();
        }}
      >
        <TextArea label="Front" rows={3} value={front} data-autofocus onChange={(e) => setFront(e.target.value)} error={tried && !front.trim() ? 'Write something on the front.' : null} />
        <Preview text={front} />
        <TextArea label="Back" rows={4} value={back} onChange={(e) => setBack(e.target.value)} error={tried && !back.trim() ? 'Write the answer on the back.' : null} hint="For maths, use dollar signs: $x^2$" />
        <Preview text={back} />
        <p role="status" className={styles.quiet}>{added > 0 && `${plural(added, 'card')} added. Write the next one, or press Done.`}</p>
      </div>
    </Dialog>
  );
}

/** Many cards at once, typed or pasted. */
export function ManyCardsDialog({ deckId, position, onClose }: { deckId: string; position: number; onClose: () => void }) {
  const db = useDb();
  const [text, setText] = useState('');
  const [tried, setTried] = useState(false);
  const read: QuickRead = readQuickCards(text);
  const save = async () => {
    if (!read.cards.length) return setTried(true);
    await db.write(async (tx) => {
      for (const [i, c] of read.cards.entries()) await tx.cards.create({ deckId, position: position + i, ...c });
    });
    onClose();
  };
  return (
    <Dialog
      open wide onClose={onClose} title="Add many cards" onSubmit={() => void save()}
      footer={<><Button onClick={onClose}>Cancel</Button><Button type="submit" variant="primary">{read.cards.length ? `Add ${plural(read.cards.length, 'card')}` : 'Add cards'}</Button></>}
    >
      <div className={styles.form}><QuickCards text={text} onChange={setText} read={read} error={tried && !read.cards.length ? 'There is no card here yet. Put :: between the front and the back.' : null} startHere /></div>
    </Dialog>
  );
}
