import type { Item } from '@uninote/core';
import { Dialog, ListRow, Select, TextField } from '@uninote/ui';
import { useState } from 'react';
import { useLibrary, useLive, useWords } from '../../data';
import { itemIcon, itemLabel } from '../papers/kinds';
import styles from './ink.module.css';

/** Choose something from a paper. Only what `can` allows is listed. */
export function PickItem({ title, paperId, skip, can, empty = 'Nothing here yet.', onPick, onClose }: {
  title: string; empty?: string; paperId: string; skip?: string; can?: (item: Item) => boolean; onPick: (item: Item) => void; onClose: () => void;
}) {
  const { papers } = useLibrary();
  const { One } = useWords();
  const [paper, setPaper] = useState(paperId);
  const [text, setText] = useState('');
  const items = useLive((db) => db.items.list({ where: { paperId: paper } }), [paper]);
  const found = items?.filter((i) => i.id !== skip && (can?.(i) ?? true) && i.title.toLowerCase().includes(text.trim().toLowerCase())).sort((a, b) => (b.week ?? -1) - (a.week ?? -1) || a.title.localeCompare(b.title));
  return (
    <Dialog open onClose={onClose} title={title}>
      <div className={styles.pair}>
        <TextField label="Name" type="search" value={text} onChange={(e) => setText(e.target.value)} autoComplete="off" />
        <Select label={One} value={paper} onChange={setPaper} options={papers.map((p) => ({ value: p.id, label: p.name }))} />
      </div>
      <ul className={styles.picks}>
        {found?.map((i) => (
          <li key={i.id}><ListRow icon={itemIcon(i)} title={i.title} detail={[itemLabel(i), i.week && `Week ${i.week}`].filter(Boolean).join(' · ')} onClick={() => onPick(i)} /></li>
        ))}
      </ul>
      {found && !found.length && <p className={styles.hint}>{text ? 'Nothing has that name.' : empty}</p>}
    </Dialog>
  );
}
