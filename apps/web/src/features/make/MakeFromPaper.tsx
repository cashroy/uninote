import type { Item } from '@uninote/core';
import { Button, EmptyState, IconFile, ListRow, Sheet } from '@uninote/ui';
import { useState } from 'react';
import type { AddActionProps } from '../../app/feature';
import { useLibrary, useLive } from '../../data';
import { itemIcon, placeLabel } from '../papers/kinds';
import { PickPaper } from '../papers/PickPaper';
import styles from './make.module.css';
import { MakeDialog } from './MakeDialog';

/** Starts from the paper: pick one document or several, then what to make from them. */
export default function MakeFromPaper({ paperId, onClose }: AddActionProps) {
  const { papers } = useLibrary();
  const [picked, setPicked] = useState(papers.some((p) => p.id === paperId) ? paperId : null);
  const [items, setItems] = useState<Item[] | null>(null);
  if (!picked) return <PickPaper title="Make from which one?" onClose={onClose} onPick={(p) => setPicked(p.id)} />;
  return items ? <MakeDialog paperId={picked} items={items} onClose={onClose} /> : <PickItems paperId={picked} onPick={setItems} onClose={onClose} />;
}

function PickItems({ paperId, onPick, onClose }: { paperId: string; onPick: (items: Item[]) => void; onClose: () => void }) {
  const all = useLive((db) => db.items.list({ where: { paperId } }), [paperId]);
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set());
  if (!all) return null;
  const items = all.filter((i) => ['file', 'note', 'recording'].includes(i.type)).sort((a, b) => (b.week ?? -1) - (a.week ?? -1) || a.position - b.position);
  const toggle = (id: string) => setChosen((was) => (was.has(id) ? new Set([...was].filter((x) => x !== id)) : new Set([...was, id])));
  return (
    <Sheet open onClose={onClose} title="Make from">
      {items.length ? (
        <>
          <ul className={styles.pick}>
            {items.map((i) => (
              <li key={i.id}>
                <label className={styles.pickRow}>
                  <input type="checkbox" checked={chosen.has(i.id)} onChange={() => toggle(i.id)} />
                  <ListRow icon={itemIcon(i)} title={i.title} detail={placeLabel(i)} />
                </label>
              </li>
            ))}
          </ul>
          <div className={styles.pickEnd}>
            <Button variant="primary" wide disabled={!chosen.size} onClick={() => onPick(items.filter((i) => chosen.has(i.id)))}>{chosen.size > 1 ? `Continue with ${chosen.size}` : 'Continue'}</Button>
          </div>
        </>
      ) : (
        <EmptyState icon={IconFile} title="Nothing to make from yet">Add slides, a document or a note first.</EmptyState>
      )}
    </Sheet>
  );
}
