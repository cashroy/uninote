import type { Card, Item } from '@uninote/core';
import { Button, Dialog, EmptyState, IconAdd, IconButton, IconDelete, IconEdit, IconLayers, TextArea, useToast } from '@uninote/ui';
import { useState } from 'react';
import { useDb, useLive } from '../../data';
import { MarkdownView } from '../notes/MarkdownView';
import { ItemWindow } from './ItemWindow';
import styles from './make.module.css';
import { SourceLink } from './SourceLink';

/** The cards in a deck, to read through and change. */
export default function DeckPage({ item }: { item: Item }) {
  const db = useDb();
  const toast = useToast();
  const deckId = item.deckId ?? '';
  const cards = useLive(async (db) => (await db.cards.list({ where: { deckId } })).sort((a, b) => a.position - b.position || a.createdAt - b.createdAt), [deckId]);
  const [editing, setEditing] = useState<Card | 'new' | null>(null);
  if (!cards) return null;
  return (
    <ItemWindow item={item} count={`${cards.length} ${cards.length === 1 ? 'card' : 'cards'}`}>
      {cards.length ? (
        <ol className={styles.cards}>
          {cards.map((c, i) => (
            <li key={c.id} className={styles.card}>
              <div className={styles.cardText}>
                <MarkdownView body={c.front} className={styles.front} />
                <MarkdownView body={c.back} />
                <SourceLink source={c.source} />
              </div>
              <div className={styles.cardEnd}>
                <IconButton icon={IconEdit} label={`Edit card ${i + 1}`} onClick={() => setEditing(c)} />
                <IconButton icon={IconDelete} label={`Delete card ${i + 1}`} onClick={() => void db.cards.remove(c.id).then(() => toast({ text: 'Card deleted', undo: () => db.cards.restore(c.id) }))} />
              </div>
            </li>
          ))}
        </ol>
      ) : <EmptyState icon={IconLayers} title="No cards here">Add one, with a question on the front and its answer on the back.</EmptyState>}
      <div><Button icon={IconAdd} onClick={() => setEditing('new')}>Add a card</Button></div>
      {editing && <EditCard card={editing === 'new' ? null : editing} deckId={deckId} position={(cards.at(-1)?.position ?? -1) + 1} onClose={() => setEditing(null)} />}
    </ItemWindow>
  );
}

function EditCard({ card, deckId, position, onClose }: { card: Card | null; deckId: string; position: number; onClose: () => void }) {
  const db = useDb();
  const [front, setFront] = useState(card?.front ?? '');
  const [back, setBack] = useState(card?.back ?? '');
  const [tried, setTried] = useState(false);
  const save = async () => {
    if (!front.trim() || !back.trim()) return setTried(true);
    const text = { front: front.trim(), back: back.trim() };
    await (card ? db.cards.update(card.id, text) : db.cards.create({ deckId, position, ...text }));
    onClose();
  };
  return (
    <Dialog
      open onClose={onClose} title={card ? 'Edit card' : 'Add a card'} onSubmit={() => void save()}
      footer={<><Button onClick={onClose}>Cancel</Button><Button type="submit" variant="primary">Save</Button></>}
    >
      <div className={styles.form}>
        <TextArea label="Front" rows={3} value={front} data-autofocus onChange={(e) => setFront(e.target.value)} error={tried && !front.trim() ? 'Write something on the front.' : null} />
        <TextArea label="Back" rows={4} value={back} onChange={(e) => setBack(e.target.value)} error={tried && !back.trim() ? 'Write the answer on the back.' : null} hint="For maths, use dollar signs: $x^2$" />
      </div>
    </Dialog>
  );
}
