import type { Item, ItemKind } from '@uninote/core';
import { Button, Dialog, Select } from '@uninote/ui';
import { useState } from 'react';
import { useLibrary, useWords } from '../../data';
import type { MovePatch } from './items';
import { KIND_OPTIONS } from './kinds';
import styles from './papers.module.css';
import { useItemActions } from './useItemActions';
import { useWeekOptions } from './weeks';

const SAME = 'same';

/** Moves one or several items, or changes their type. What differs between them starts as "Leave as it is". */
export function MoveDialog({ items, onClose, onMoved }: { items: readonly Item[]; onClose: () => void; onMoved?: () => void }) {
  const { papers } = useLibrary();
  const { One } = useWords();
  const { move } = useItemActions();
  const shared = <V,>(pick: (item: Item) => V): V | typeof SAME => (items.every((i) => pick(i) === pick(items[0]!)) ? pick(items[0]!) : SAME);
  const files = items.filter((i) => i.type === 'file');
  const [paperId, setPaperId] = useState<string>(shared((i) => i.paperId));
  const [week, setWeek] = useState<string>(shared((i) => String(i.week ?? 'none')));
  const [kind, setKind] = useState<string>(files.length ? (files.every((i) => i.kind === files[0]!.kind) ? files[0]!.kind : SAME) : SAME);
  const weeks = useWeekOptions(papers.find((p) => p.id === paperId) ?? null, items.map((i) => i.week));
  const leave = { value: SAME, label: 'Leave as it is' };

  const save = async () => {
    const patch: MovePatch = {
      ...(paperId !== SAME && items.some((i) => i.paperId !== paperId) ? { paperId } : {}),
      ...(week !== SAME && items.some((i) => String(i.week ?? 'none') !== week) ? { week: week === 'none' ? null : Number(week) } : {}),
      ...(kind !== SAME && files.some((i) => i.kind !== kind) ? { kind: kind as ItemKind } : {}),
    };
    onClose();
    if (!Object.keys(patch).length) return;
    await move(items.map((i) => i.id), patch);
    onMoved?.();
  };
  return (
    <Dialog
      open onClose={onClose} title={items.length === 1 ? `Move ${items[0]!.title}` : `Move ${items.length} items`} onSubmit={() => void save()}
      footer={<><Button onClick={onClose}>Cancel</Button><Button type="submit" variant="primary">Move</Button></>}
    >
      <div className={styles.form}>
        <Select
          label={One} value={paperId} onChange={setPaperId} data-autofocus
          options={[...(shared((i) => i.paperId) === SAME ? [leave] : []), ...papers.map((p) => ({ value: p.id, label: p.name }))]}
        />
        <Select label="Week" value={week} onChange={setWeek} options={[...(shared((i) => i.week) === SAME ? [leave] : []), ...weeks]} />
        {files.length > 0 && (
          <Select label="Type" value={kind} onChange={setKind} options={[...(files.some((i) => i.kind !== files[0]!.kind) ? [leave] : []), ...KIND_OPTIONS]} />
        )}
      </div>
    </Dialog>
  );
}
