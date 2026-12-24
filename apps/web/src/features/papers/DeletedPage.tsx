import { Button, Dialog, EmptyState, IconDelete, ListRow, PaperDot, useToast } from '@uninote/ui';
import { useState } from 'react';
import { Page } from '../../app/Page';
import { useDb, useFiles, useLive, useWords } from '../../data';
import { fileSize } from '../viewer/format';
import { deleteItems, emptyDeleted, KEEP_DAYS, listDeleted, restoreItems, restorePaper } from './items';
import { itemIcon } from './kinds';
import styles from './papers.module.css';

const DAY = 86_400_000;
const ago = (at: number) => {
  const days = Math.floor((Date.now() - at) / DAY);
  return days < 1 ? 'Deleted today' : days === 1 ? 'Deleted yesterday' : `Deleted ${days} days ago`;
};

export default function DeletedPage() {
  const db = useDb();
  const files = useFiles();
  const toast = useToast();
  const { one } = useWords();
  const deleted = useLive(listDeleted, []);
  const [asking, setAsking] = useState(false);
  if (!deleted) return null;
  const { items, papers } = deleted;
  const count = items.length + papers.length;
  const empty = async () => {
    setAsking(false);
    const freed = await emptyDeleted(db, files);
    toast({ text: freed ? `Emptied. ${fileSize(freed)} freed on this device.` : 'Emptied' });
  };
  return (
    <Page
      narrow title="Recently deleted" detail={count > 0 && `Kept for ${KEEP_DAYS} days, then removed.`}
      actions={count > 0 && <Button onClick={() => setAsking(true)}>Empty</Button>}
    >
      {count ? (
        <ul className={styles.list}>
          {papers.map(({ paper, at }) => (
            <li key={paper.id}>
              <ListRow
                lead={<PaperDot colour={paper.colour} />} title={paper.name} detail={`Everything in this ${one} · ${ago(at)}`}
                trail={
                  <Button
                    size="sm" aria-label={`Restore ${paper.name}`}
                    onClick={() => void restorePaper(db, paper.id).then(() => toast({ text: `${paper.name} is back` }))}
                  >
                    Restore
                  </Button>
                }
              />
            </li>
          ))}
          {items.map(({ item, paper, at }) => (
            <li key={item.id}>
              <ListRow
                icon={itemIcon(item)} title={item.title} detail={`${paper.name} · ${ago(at)}`}
                trail={
                  <Button
                    size="sm" aria-label={`Restore ${item.title}`}
                    onClick={() => void restoreItems(db, [item.id]).then(() => toast({ text: `${item.title} is back in ${paper.name}`, undo: () => deleteItems(db, [item.id]) }))}
                  >
                    Restore
                  </Button>
                }
              />
            </li>
          ))}
        </ul>
      ) : (
        <EmptyState icon={IconDelete} title="Nothing here">What you delete stays here for {KEEP_DAYS} days, in case you want it back.</EmptyState>
      )}
      <Dialog
        open={asking} onClose={() => setAsking(false)} title="Empty Recently deleted?"
        footer={<><Button onClick={() => setAsking(false)}>Cancel</Button><Button variant="primary" onClick={() => void empty()}>Delete for good</Button></>}
      >
        <p>{count === 1 ? 'One thing' : `${count} things`} will be deleted for good. This cannot be undone.</p>
      </Dialog>
    </Page>
  );
}
