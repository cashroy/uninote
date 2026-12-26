import { groupByWeek, type Item } from '@uninote/core';
import { Button, EmptyState, IconDown, IconFile, Select } from '@uninote/ui';
import { useId, useState } from 'react';
import { useCurrentWeek, useDb, useLibrary, useLive } from '../../data';
import { setCurrentWeek } from '../settings/term';
import { dropTarget } from './drag';
import { FileButton } from './FileButton';
import { DropStrip, ItemArea, ItemList } from './ItemList';
import { weekLabel } from './kinds';
import styles from './papers.module.css';
import { useItemActions } from './useItemActions';
import { usePaper } from './usePaper';
import { useWeekOptions } from './weeks';

export default function OverviewTab() {
  const paper = usePaper();
  const { term } = useLibrary();
  const week = useCurrentWeek(paper);
  const items = useLive((db) => db.items.list({ where: { paperId: paper.id } }), [paper.id]);
  const weeks = useWeekOptions(paper, items?.map((i) => i.week));
  if (!items) return null;
  const sections = groupByWeek(items, week);
  return (
    <>
      {!term && <SetWeek />}
      {items.length ? (
        <ItemArea items={sections.flatMap((s) => s.items)}>
        <DropStrip weeks={weeks} />
        <div className={styles.weeks}>
          {sections.map((s, i) => (
            <Week key={s.week ?? 'none'} week={s.week} items={s.items} now={s.week !== null && s.week === week} startOpen={i === 0 || s.week === null} />
          ))}
        </div>
        </ItemArea>
      ) : (
        <EmptyState
          icon={IconFile} title={week ? `Nothing in week ${week} yet` : 'Nothing here yet'}
          action={<FileButton paperId={paper.id} variant="secondary">Choose files</FileButton>}
        >
          Drop slides, readings or photos anywhere on this page. They are sorted into weeks for you.
        </EmptyState>
      )}
    </>
  );
}

function Week({ week, items, now, startOpen }: { week: number | null; items: Item[]; now: boolean; startOpen: boolean }) {
  const id = useId();
  const [open, setOpen] = useState(startOpen);
  const { move } = useItemActions();
  return (
    <section className={styles.week} {...dropTarget((ids) => void move(ids, { week }))}>
      <h2>
        <button type="button" className={styles.weekHead} aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>
          <IconDown />
          {weekLabel(week)}
          {now && <span className={styles.now}>Now</span>}
          <span className={styles.count}>{items.length} {items.length === 1 ? 'item' : 'items'}</span>
        </button>
      </h2>
      <div id={id} hidden={!open}>
        {items.length ? (
          <ItemList items={items} />
        ) : (
          <p className={styles.nothing}>Nothing here yet.</p>
        )}
      </div>
    </section>
  );
}

const WEEKS = Array.from({ length: 16 }, (_, i) => ({ value: String(i + 1), label: `Week ${i + 1}` }));

/** Shown until we know when the term started, because weeks are how a paper is laid out. */
function SetWeek() {
  const db = useDb();
  const { today } = useLibrary();
  const [week, setWeek] = useState('1');
  return (
    <div className={styles.setWeek}>
      <p><strong>Which week of classes is it?</strong> Then this week opens first.</p>
      <Select label="Week" hideLabel options={WEEKS} value={week} onChange={setWeek} />
      <Button onClick={() => void setCurrentWeek(db, today, Number(week))}>Set week</Button>
    </div>
  );
}
