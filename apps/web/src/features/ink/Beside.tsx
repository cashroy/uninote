import type { Item } from '@uninote/core';
import { Button, EmptyState, IconBeside, IconButton, IconClose } from '@uninote/ui';
import { useState } from 'react';
import { ITEM_VIEWS } from '../../app/features';
import { Loaded } from '../../app/lazy';
import { useLive } from '../../data';
import styles from './ink.module.css';
import { PickItem } from './PickItem';

const typed = () => import('./NoteBeside');
const viewFor = (item: Item) => ITEM_VIEWS.find((v) => v.appliesTo(item))?.beside ?? (item.noteId ? typed : undefined);

/** Another note next to this one: typed, or anything whose feature gives it a `beside` view. */
export function Beside({ item, shownId, onShow, onClose }: { item: Item; shownId: string | null; onShow: (id: string) => void; onClose: () => void }) {
  const [picking, setPicking] = useState(shownId === null);
  const shown = useLive(async (db) => (shownId ? ((await db.items.get(shownId)) ?? null) : null), [shownId]);
  const load = shown && viewFor(shown);
  return (
    <aside className={styles.beside} aria-label="Beside this">
      <div className={styles.panelHead}>
        <h2>{shown?.title ?? 'Beside this'}</h2>
        <Button size="sm" onClick={() => setPicking(true)}>{shown ? 'Change' : 'Choose'}</Button>
        <IconButton icon={IconClose} label="Close what is beside" onClick={onClose} />
      </div>
      <div className={styles.besideBody}>
        {load ? <Loaded key={shown.id} load={load} props={{ item: shown }} /> : shown !== undefined && (
          <EmptyState icon={IconBeside} title="Nothing beside this yet">Choose another note to read or write next to this one.</EmptyState>
        )}
      </div>
      {picking && (
        <PickItem
          title="Show beside this" paperId={item.paperId} skip={item.id} can={(i) => !!viewFor(i)} empty="No other notes here yet. Files cannot sit beside handwriting so far."
          onPick={(i) => {
            onShow(i.id);
            setPicking(false);
          }}
          onClose={() => {
            setPicking(false);
            if (!shownId) onClose();
          }}
        />
      )}
    </aside>
  );
}
