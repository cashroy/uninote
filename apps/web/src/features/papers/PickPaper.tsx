import type { Paper } from '@uninote/core';
import { Button, EmptyState, IconPapers, ListRow, PaperDot, Sheet } from '@uninote/ui';
import { useState } from 'react';
import { useLibrary, useWords } from '../../data';
import { lastPaper } from './last';
import { PaperDialog } from './PaperDialog';
import styles from './papers.module.css';

/** Asks which paper with one tap. The last one opened comes first. */
export function PickPaper({ title, onPick, onClose }: { title: string; onPick: (paper: Paper) => void; onClose: () => void }) {
  const { papers } = useLibrary();
  const { one } = useWords();
  const [adding, setAdding] = useState(false);
  const last = lastPaper();
  const order = [...papers].sort((a, b) => Number(b.id === last) - Number(a.id === last));
  if (adding) return <PaperDialog open onClose={() => setAdding(false)} onSaved={onPick} />;
  return (
    <Sheet open onClose={onClose} title={title}>
      {order.length ? (
        <>
          <ul className={styles.list}>
            {order.map((p) => (
              <li key={p.id}><ListRow title={p.name} detail={p.title} lead={<PaperDot colour={p.colour} />} onClick={() => onPick(p)} /></li>
            ))}
          </ul>
          <Button wide onClick={() => setAdding(true)}>New {one}</Button>
        </>
      ) : (
        <EmptyState icon={IconPapers} title={`Add a ${one} first`} action={<Button variant="primary" onClick={() => setAdding(true)}>Add a {one}</Button>}>
          Everything in UniNote belongs to a {one}.
        </EmptyState>
      )}
    </Sheet>
  );
}
