import { groupByWeek, type Item } from '@uninote/core';
import { Button, EmptyState, IconDown, IconFile, IconButton, IconMore, ListRow, Menu, Select } from '@uninote/ui';
import { useId, useState } from 'react';
import { Link } from 'react-router';
import type { ItemAction } from '../../app/feature';
import { ITEM_ACTIONS } from '../../app/features';
import { Loaded } from '../../app/lazy';
import { paths } from '../../app/paths';
import { useCurrentWeek, useDb, useLibrary, useLive } from '../../data';
import { setCurrentWeek } from '../settings/term';
import { itemIcon, itemLabel } from './kinds';
import styles from './papers.module.css';
import { usePaper } from './usePaper';

export default function OverviewTab() {
  const paper = usePaper();
  const { term } = useLibrary();
  const week = useCurrentWeek(paper);
  const items = useLive((db) => db.items.list({ where: { paperId: paper.id } }), [paper.id]);
  if (!items) return null;
  const sections = groupByWeek(items, week);
  return (
    <>
      {!term && <SetWeek />}
      {items.length ? (
        <div className={styles.weeks}>
          {sections.map((s, i) => (
            <Week key={s.week ?? 'none'} week={s.week} items={s.items} now={s.week !== null && s.week === week} startOpen={i === 0 || s.week === null} />
          ))}
        </div>
      ) : (
        <EmptyState icon={IconFile} title={week ? `Nothing in week ${week} yet` : 'Nothing here yet'}>
          Slides, notes and recordings will show here, week by week. Adding them is not built yet.
        </EmptyState>
      )}
    </>
  );
}

function Week({ week, items, now, startOpen }: { week: number | null; items: Item[]; now: boolean; startOpen: boolean }) {
  const id = useId();
  const [open, setOpen] = useState(startOpen);
  return (
    <section className={styles.week}>
      <h2>
        <button type="button" className={styles.weekHead} aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>
          <IconDown />
          {week === null ? 'Any week' : `Week ${week}`}
          {now && <span className={styles.now}>Now</span>}
          <span className={styles.count}>{items.length} {items.length === 1 ? 'item' : 'items'}</span>
        </button>
      </h2>
      <div id={id} hidden={!open}>
        {items.length ? (
          <ul>{items.map((item) => <li key={item.id}><ItemRow item={item} /></li>)}</ul>
        ) : (
          <p className={styles.nothing}>Nothing here yet.</p>
        )}
      </div>
    </section>
  );
}

function ItemRow({ item }: { item: Item }) {
  const [action, setAction] = useState<ItemAction | null>(null);
  const actions = ITEM_ACTIONS.filter((a) => a.appliesTo?.(item) ?? true);
  return (
    <>
      <ListRow
        icon={itemIcon(item)} title={item.title} detail={itemLabel(item)} link={(props) => <Link to={paths.item(item)} {...props} />}
        trail={actions.length > 0 && (
          <Menu label={`${item.title} options`} items={actions.map((a) => ({ label: a.label, icon: a.icon, onSelect: () => setAction(a) }))}>
            <IconButton icon={IconMore} label={`More for ${item.title}`} />
          </Menu>
        )}
      />
      {action && <Loaded load={action.load} props={{ item, onClose: () => setAction(null) }} />}
    </>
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
