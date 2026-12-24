import type { Item } from '@uninote/core';
import { Dialog, ListRow, Select, TextField } from '@uninote/ui';
import { useState } from 'react';
import { useLibrary, useLive, useWords } from '../../data';
import { itemIcon, itemLabel } from '../papers/kinds';
import styles from './ink.module.css';

/** Choose something from a paper. `can` says which ones may be picked, and why the rest may not. */
export function PickItem({ title, paperId, skip, can, onPick, onClose }: {
  title: string; paperId: string; skip?: string; can?: (item: Item) => string | null; onPick: (item: Item) => void; onClose: () => void;
}) {
  const { papers } = useLibrary();
  const { One } = useWords();
  const [paper, setPaper] = useState(paperId);
  const [text, setText] = useState('');
  const items = useLive((db) => db.items.list({ where: { paperId: paper } }), [paper]);
  const found = items?.filter((i) => i.id !== skip && i.title.toLowerCase().includes(text.trim().toLowerCase())).sort((a, b) => (b.week ?? -1) - (a.week ?? -1) || a.title.localeCompare(b.title));
  return (
    <Dialog open onClose={onClose} title={title}>
      <div className={styles.pair}>
        <TextField label="Name" type="search" value={text} onChange={(e) => setText(e.target.value)} autoComplete="off" />
        <Select label={One} value={paper} onChange={setPaper} options={papers.map((p) => ({ value: p.id, label: p.name }))} />
      </div>
      <ul className={styles.picks}>
        {found?.map((i) => {
          const why = can?.(i) ?? null;
          return (
            <li key={i.id} data-off={why ? true : undefined}>
              <ListRow icon={itemIcon(i)} title={i.title} detail={why ?? [itemLabel(i), i.week && `Week ${i.week}`].filter(Boolean).join(' · ')} {...(why ? {} : { onClick: () => onPick(i) })} />
            </li>
          );
        })}
      </ul>
      {found && !found.length && <p className={styles.hint}>Nothing here to choose.</p>}
    </Dialog>
  );
}
