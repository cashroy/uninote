import type { Item, ItemKind } from '@uninote/core';
import { EmptyState, IconDelete, IconFile, Select, TextField } from '@uninote/ui';
import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { paths } from '../../app/paths';
import { useDates, useLive } from '../../data';
import { localDate } from '@uninote/core';
import { matchTitle, wordsOf } from '../search/words';
import { fileSize, formatLabel } from '../viewer/format';
import { dropTarget } from './drag';
import { FileButton } from './FileButton';
import { DropStrip, ItemArea, ItemList } from './ItemList';
import { itemLabel, KIND_LABELS, weekLabel } from './kinds';
import styles from './papers.module.css';
import { useItemActions } from './useItemActions';
import { usePaper } from './usePaper';
import { useWeekOptions } from './weeks';

type Sort = 'type' | 'week' | 'newest' | 'name';
const SORTS: { value: Sort; label: string }[] = [
  { value: 'type', label: 'By type' }, { value: 'week', label: 'By week' }, { value: 'newest', label: 'Newest first' }, { value: 'name', label: 'By name' },
];
const KEY = 'uninote.filesSort';
const KIND_ORDER = Object.keys(KIND_LABELS) as ItemKind[];
const TYPE_ORDER: Item['type'][] = ['file', 'recording', 'note', 'notebook', 'deck', 'quiz', 'link'];

const byName = (a: Item, b: Item) => a.title.localeCompare(b.title, undefined, { numeric: true, sensitivity: 'base' });
/** Notes, recordings and links are types of their own here, and lecture recordings another than tutorial recordings. */
const typeOf = (i: Item) => (i.type === 'file' ? i.kind : i.type === 'recording' || i.type === 'note' ? itemLabel(i) : i.type);

interface Group {
  key: string;
  label: string | null;
  items: Item[];
  drop?: { kind: ItemKind } | { week: number | null };
}

export default function FilesTab() {
  const paper = usePaper();
  const { date } = useDates();
  const { move } = useItemActions();
  const [text, setText] = useState('');
  const [type, setType] = useState('all');
  const [week, setWeek] = useState('all');
  const [sort, setSort] = useState<Sort>(() => SORTS.find((s) => s.value === localStorage.getItem(KEY))?.value ?? 'type');
  const data = useLive(async (db) => {
    const [items, files] = await Promise.all([db.items.list({ where: { paperId: paper.id } }), db.files.list()]);
    return { items, files: new Map(files.map((f) => [f.id, f])) };
  }, [paper.id]);
  const weeks = useWeekOptions(paper, data?.items.map((i) => i.week));

  const groups = useMemo((): Group[] => {
    const typed = wordsOf(text);
    const shown = (data?.items ?? []).filter(
      (i) => (type === 'all' || typeOf(i) === type) && (week === 'all' || String(i.week ?? 'none') === week) && (!typed.length || matchTitle(typed, i.title) > 0),
    );
    if (sort === 'newest') return [{ key: 'all', label: null, items: shown.sort((a, b) => b.createdAt - a.createdAt || byName(a, b)) }];
    if (sort === 'name') return [{ key: 'all', label: null, items: shown.sort(byName) }];
    const made = new Map<string, Group>();
    for (const item of shown) {
      const key = sort === 'week' ? String(item.week ?? 'none') : typeOf(item);
      const group: Group = made.get(key) ?? {
        key, items: [],
        label: sort === 'week' ? weekLabel(item.week) : item.type === 'file' && item.kind === 'other' ? 'Other files' : itemLabel(item),
        ...(sort === 'week' ? { drop: { week: item.week } } : item.type === 'file' ? { drop: { kind: item.kind } } : {}),
      };
      group.items.push(item);
      made.set(key, group);
    }
    const rank = (g: Group) =>
      sort === 'week' ? -(g.items[0]!.week ?? -1) : KIND_ORDER.indexOf(g.items[0]!.kind) + KIND_ORDER.length * TYPE_ORDER.indexOf(g.items[0]!.type);
    for (const g of made.values()) g.items.sort((a, b) => (sort === 'type' ? (b.week ?? 99) - (a.week ?? 99) : 0) || byName(a, b));
    return [...made.values()].sort((a, b) => rank(a) - rank(b));
  }, [data, text, type, week, sort]);

  if (!data) return null;
  const types = [...new Map(data.items.map((i) => [typeOf(i), i.type === 'file' && i.kind === 'other' ? 'Other files' : itemLabel(i)]))]
    .sort((a, b) => a[1].localeCompare(b[1]));
  const order = groups.flatMap((g) => g.items);
  const about = (item: Item) => {
    const file = item.fileId ? data.files.get(item.fileId) : undefined;
    return [sort === 'type' ? weekLabel(item.week) : itemLabel(item), sort !== 'type' && sort !== 'week' && weekLabel(item.week), file && formatLabel(file), file && fileSize(file.size),
      sort === 'newest' && date(localDate(new Date(item.createdAt)))].filter(Boolean).join(' · ');
  };
  const deleted = <Link to={paths.deleted} className={styles.deletedLink}><IconDelete />Recently deleted</Link>;
  if (!data.items.length) {
    return (
      <>
        <EmptyState icon={IconFile} title="No files yet" action={<FileButton paperId={paper.id} variant="secondary">Choose files</FileButton>}>
          Drop files anywhere on this page, paste them, or choose them. The type and week are guessed for you.
        </EmptyState>
        {deleted}
      </>
    );
  }
  return (
    <ItemArea items={order}>
      <div className={styles.filters}>
        <TextField label="Filter by name" hideLabel placeholder="Filter by name" type="search" value={text} onChange={(e) => setText(e.target.value)} autoComplete="off" />
        <Select label="Type" hideLabel value={type} onChange={setType} options={[{ value: 'all', label: 'All types' }, ...types.map(([value, label]) => ({ value, label }))]} />
        <Select label="Week" hideLabel value={week} onChange={setWeek} options={[{ value: 'all', label: 'All weeks' }, ...weeks]} />
        <Select
          label="Sort" hideLabel value={sort} options={SORTS}
          onChange={(v) => {
            setSort(v);
            localStorage.setItem(KEY, v);
          }}
        />
      </div>
      <DropStrip weeks={weeks} types />
      {order.length ? (
        groups.map((g) => (
          <section key={g.key} className={styles.group} {...(g.drop ? dropTarget((ids) => void move(ids, g.drop!)) : {})}>
            {g.label && <h2>{g.label}<span className={styles.count}>{g.items.length}</span></h2>}
            <ItemList items={g.items} detail={about} />
          </section>
        ))
      ) : (
        <p className={styles.nothing}>Nothing matches.</p>
      )}
      {deleted}
    </ItemArea>
  );
}
