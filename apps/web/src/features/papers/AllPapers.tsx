import {
  archivePaper, deletePaper, listArchivedPapers, type Paper, reorderPapers, unarchivePaper, undoDelete,
} from '@uninote/core';
import {
  Button, EmptyState, IconAdd, IconArchive, IconButton, IconDelete, IconEdit, IconMore, IconMoveDown, IconMoveUp, IconPapers, IconRestore,
  ListRow, Menu, PaperDot, useToast,
} from '@uninote/ui';
import { useState } from 'react';
import { Link } from 'react-router';
import { Page } from '../../app/Page';
import { paths } from '../../app/paths';
import { useDb, useLibrary, useLive, useWords } from '../../data';
import { PaperDialog } from './PaperDialog';
import styles from './papers.module.css';

export default function AllPapers() {
  const db = useDb();
  const { papers } = useLibrary();
  const archived = useLive(listArchivedPapers, []);
  const { one, Many } = useWords();
  const toast = useToast();
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<Paper | null>(null);

  const move = async (index: number, by: number) => {
    const ids = papers.map((p) => p.id);
    const [id] = ids.splice(index, 1);
    ids.splice(index + by, 0, id!);
    await reorderPapers(db, ids);
    toast({ text: `${papers[index]!.name} is now ${index + by + 1} of ${papers.length}` });
  };
  const archive = async (paper: Paper) => {
    await archivePaper(db, paper.id);
    toast({ text: `${paper.name} archived`, undo: () => unarchivePaper(db, paper.id) });
  };
  const remove = async (paper: Paper) => {
    const receipt = await deletePaper(db, paper.id);
    toast({ text: `${paper.name} and everything in it deleted`, undo: () => undoDelete(db, receipt) });
  };
  const link = (paper: Paper) => (props: { className: string; children: React.ReactNode }) => <Link to={paths.paper(paper.id)} {...props} />;

  return (
    <Page
      narrow title={`All ${Many.toLowerCase()}`}
      actions={papers.length > 0 && <Button icon={IconAdd} onClick={() => setAdding(true)}>New {one}</Button>}
    >
      {papers.length ? (
        <ul className={styles.list}>
          {papers.map((p, i) => (
            <li key={p.id}>
              <ListRow
                title={p.name} detail={p.title} lead={<PaperDot colour={p.colour} />} link={link(p)}
                trail={
                  <>
                    <IconButton icon={IconMoveUp} label={`Move ${p.name} up`} disabled={i === 0} onClick={() => void move(i, -1)} />
                    <IconButton icon={IconMoveDown} label={`Move ${p.name} down`} disabled={i === papers.length - 1} onClick={() => void move(i, 1)} />
                    <Menu
                      label={`${p.name} options`}
                      items={[
                        { label: 'Edit', icon: IconEdit, onSelect: () => setEditing(p) },
                        { label: 'Archive', icon: IconArchive, onSelect: () => void archive(p) },
                      ]}
                    >
                      <IconButton icon={IconMore} label={`More for ${p.name}`} />
                    </Menu>
                  </>
                }
              />
            </li>
          ))}
        </ul>
      ) : (
        <EmptyState icon={IconPapers} title={`No ${Many.toLowerCase()} yet`} action={<Button variant="primary" onClick={() => setAdding(true)}>Add a {one}</Button>}>
          Each {one} gets its own space for files, notes and study, week by week.
        </EmptyState>
      )}
      {!!archived?.length && (
        <section className={styles.section}>
          <h2>Archived</h2>
          <ul className={styles.list}>
            {archived.map((p) => (
              <li key={p.id}>
                <ListRow
                  title={p.name} detail={p.title} lead={<PaperDot colour={p.colour} />} link={link(p)}
                  trail={
                    <Menu
                      label={`${p.name} options`}
                      items={[
                        { label: 'Bring back', icon: IconRestore, onSelect: () => void unarchivePaper(db, p.id) },
                        'line',
                        { label: `Delete ${one}`, icon: IconDelete, onSelect: () => void remove(p) },
                      ]}
                    >
                      <IconButton icon={IconMore} label={`More for ${p.name}`} />
                    </Menu>
                  }
                />
              </li>
            ))}
          </ul>
        </section>
      )}
      <Link to={paths.deleted} className={styles.deletedLink}><IconDelete />Recently deleted</Link>
      <PaperDialog open={adding} onClose={() => setAdding(false)} />
      <PaperDialog open={!!editing} {...(editing ? { paper: editing } : {})} onClose={() => setEditing(null)} />
    </Page>
  );
}
