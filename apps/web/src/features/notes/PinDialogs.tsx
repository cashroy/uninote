import type { Item } from '@uninote/core';
import { EmptyState, IconFile, IconNote, ListRow, Sheet, TextField, useToast } from '@uninote/ui';
import { useState } from 'react';
import { useDb, useLive } from '../../data';
import { itemIcon, placeLabel } from '../papers/kinds';
import { matchTitle, wordsOf } from '../search/words';
import styles from './notes.module.css';
import { pinNote } from './save';

function PickItem({ title, items, empty, onPick, onClose }: { title: string; items: Item[] | undefined; empty: { icon: typeof IconNote; title: string; text: string }; onPick: (item: Item) => void; onClose: () => void }) {
  const [text, setText] = useState('');
  const typed = wordsOf(text);
  const found = (items ?? [])
    .map((item) => ({ item, score: typed.length ? matchTitle(typed, item.title) : 1 }))
    .filter((f) => f.score > 0)
    .sort((a, b) => b.score - a.score || b.item.createdAt - a.item.createdAt);
  return (
    <Sheet open onClose={onClose} title={title}>
      {items && !items.length ? <EmptyState icon={empty.icon} title={empty.title}>{empty.text}</EmptyState> : (
        <>
          <TextField label="Find" hideLabel placeholder="Find" value={text} onChange={(e) => setText(e.target.value)} autoComplete="off" />
          <ul className={styles.pick}>
            {found.slice(0, 40).map(({ item }) => <li key={item.id}><ListRow icon={itemIcon(item)} title={item.title} detail={placeLabel(item)} onClick={() => onPick(item)} /></li>)}
          </ul>
        </>
      )}
    </Sheet>
  );
}

/** Picks a note in this paper to pin to the open document. */
export function PickNote({ paperId, not, onPick, onClose }: { paperId: string; not: readonly string[]; onPick: (note: Item) => void; onClose: () => void }) {
  const items = useLive((db) => db.items.list({ where: { paperId } }), [paperId]);
  return (
    <PickItem
      title="Pin a note here" items={items?.filter((i) => i.type === 'note' && !not.includes(i.id))} onPick={onPick} onClose={onClose}
      empty={{ icon: IconNote, title: 'No other notes yet', text: 'Notes you make in this paper can be pinned here.' }}
    />
  );
}

/** The menu entry on a note: pins it to a document, or lets it go again. */
export default function PinAction({ item, onClose }: { item: Item; onClose: () => void }) {
  const db = useDb();
  const toast = useToast();
  const items = useLive((db) => db.items.list({ where: { paperId: item.paperId } }), [item.paperId]);
  return (
    <PickItem
      title="Pin to a document" items={items?.filter((i) => i.type === 'file')} onClose={onClose}
      empty={{ icon: IconFile, title: 'No documents yet', text: 'Add a file to this paper, then pin the note to it.' }}
      onPick={(doc) => {
        onClose();
        void pinNote(db, item.noteId!, doc.id).then((undo) => toast({ text: `Pinned to ${doc.title}`, undo }));
      }}
    />
  );
}
