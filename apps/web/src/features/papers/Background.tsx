import type { Item, ItemKind } from '@uninote/core';
import { Button, cx, IconAlert, IconButton, IconCheck, IconClose, IconDown, useToast } from '@uninote/ui';
import { type ChangeEvent, useEffect, useSyncExternalStore } from 'react';
import { Link, useLocation } from 'react-router';
import { paths } from '../../app/paths';
import { useDb, useFiles, useLibrary, useLive, useWords } from '../../data';
import { addFiles, adding, closeTray, type Entry, markChosen, undoAdding } from './add';
import { watchPaperRow } from './drag';
import { moveItems, type MovePatch, tidyUp } from './items';
import { itemIcon, KIND_OPTIONS } from './kinds';
import { PickPaper } from './PickPaper';
import styles from './tray.module.css';
import { useItemActions } from './useItemActions';
import { useWeekOptions } from './weeks';

/** Always there: takes pasted files, and shows files as they are added. */
export default function Background() {
  const db = useDb();
  const files = useFiles();
  const { pathname } = useLocation();
  const { move } = useItemActions();
  const state = useSyncExternalStore(adding.subscribe, adding.get);
  const itemId = /^\/items\/([^/]+)/.exec(pathname)?.[1];
  const inPaper = /^\/papers\/([^/]+)/.exec(pathname)?.[1];

  useEffect(() => {
    const paperHere = async () => {
      if (itemId) return (await db.items.get(itemId))?.paperId ?? null;
      return inPaper ? ((await db.papers.get(inPaper))?.id ?? null) : null;
    };
    const take = (list: File[]) => void paperHere().then((id) => addFiles(db, files, list, id, !!itemId));
    const onPaste = (e: ClipboardEvent) => {
      const list = [...(e.clipboardData?.files ?? [])];
      if (!list.length || e.defaultPrevented) return;
      // Copying from a spreadsheet or a web page puts a picture beside the text. In a text box, the text is meant.
      if ((e.target as Element | null)?.closest?.('input, textarea, [contenteditable]') && e.clipboardData?.types.includes('text/plain')) return;
      e.preventDefault();
      take(list.map(namePasted));
    };
    const isFile = (e: DragEvent) => !!itemId && !e.defaultPrevented && (e.dataTransfer?.types.includes('Files') ?? false);
    // The app frame takes drops everywhere else. A document fills the window without it.
    const onOver = (e: DragEvent) => isFile(e) && e.preventDefault();
    const onDrop = (e: DragEvent) => {
      if (!isFile(e)) return;
      e.preventDefault();
      take([...(e.dataTransfer?.files ?? [])]);
    };
    addEventListener('paste', onPaste);
    addEventListener('dragover', onOver);
    addEventListener('drop', onDrop);
    return () => {
      removeEventListener('paste', onPaste);
      removeEventListener('dragover', onOver);
      removeEventListener('drop', onDrop);
    };
  }, [db, files, itemId, inPaper]);

  useEffect(() => watchPaperRow((ids, paperId) => void move(ids, { paperId })), [move]);
  useEffect(() => {
    const timer = setTimeout(() => void tidyUp(db, files).catch(console.warn), 20_000);
    return () => clearTimeout(timer);
  }, [db, files]);

  if (state.asking) {
    const n = state.asking.length;
    return (
      <PickPaper
        title={`Where ${n === 1 ? 'does this file' : `do these ${n} files`} go?`} onClose={closeTray}
        onPick={(paper) => addFiles(db, files, state.asking!, paper.id, state.inViewer)}
      />
    );
  }
  if (!state.entries.length || (itemId && !state.inViewer)) return null;
  return <Tray entries={state.entries} paperId={state.paperId!} />;
}

/** Pasted pictures are all called image.png, which says nothing later. */
function namePasted(file: File): File {
  if (!/^image\.\w+$/.test(file.name)) return file;
  const at = new Date();
  const when = `${at.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })} ${at.toTimeString().slice(0, 5).replace(':', '.')}`;
  return new File([file], `Pasted picture ${when}.${file.name.split('.').pop()}`, { type: file.type });
}

function Tray({ entries, paperId }: { entries: readonly Entry[]; paperId: string }) {
  const db = useDb();
  const { papers } = useLibrary();
  const { one } = useWords();
  const toast = useToast();
  const ids = entries.flatMap((e) => (e.itemId && e.state === 'added' ? [e.itemId] : []));
  const idList = ids.join();
  const items = useLive(
    async (db) => new Map((await Promise.all(idList.split(',').filter(Boolean).map((id) => db.items.get(id)))).flatMap((i) => (i ? [[i.id, i]] : []))),
    [idList],
  );
  const live = [...(items?.values() ?? [])];
  const now = live[0]?.paperId ?? paperId;
  const busy = entries.filter((e) => e.state === 'waiting' || e.state === 'saving').length;
  const failed = entries.filter((e) => e.state === 'failed').length;
  const paper = papers.find((p) => p.id === now);
  const change = async (which: readonly Item[], patch: MovePatch) => {
    which.forEach((i) => markChosen(i.id));
    await moveItems(db, which.map((i) => i.id), patch);
  };
  const undo = async () => {
    const { count, redo } = await undoAdding(db);
    toast({ text: count === 1 ? 'File taken back out' : `${count} files taken back out`, action: { label: 'Keep them', run: () => void redo() } });
  };
  const heading = busy
    ? `Adding ${entries.length - busy + 1} of ${entries.length}`
    : ids.length ? `Added ${ids.length === 1 ? '1 file' : `${ids.length} files`}`
    : failed ? 'Nothing was added' : 'Already here';
  return (
    <section aria-label="Files being added" className={styles.tray}>
      <header>
        <strong role="status">{heading}</strong>
        {live.length > 0 && paper && (
          <Chip label={`${one[0]!.toUpperCase()}${one.slice(1)} for these files`} value={now} options={papers.map((p) => ({ value: p.id, label: p.name }))} onChange={(id) => void change(live, { paperId: id })} />
        )}
        <span className={styles.gap} />
        {ids.length > 0 && !busy && <Button variant="quiet" size="sm" onClick={() => void undo()}>Undo</Button>}
        <IconButton icon={IconClose} label="Close" onClick={closeTray} />
      </header>
      <ul>
        {live.length > 1 && !busy && (
          <li className={styles.all}>
            <span className={styles.name}>All {live.length}</span>
            <Chips items={live} onChange={(patch) => void change(live, patch)} />
          </li>
        )}
        {entries.map((e) => {
          const item = e.itemId ? items?.get(e.itemId) : undefined;
          const Icon = e.state === 'failed' ? IconAlert : item ? itemIcon(item) : IconCheck;
          return (
            <li key={e.key} data-state={e.state}>
              <span className={styles.lead}>{e.state === 'waiting' || e.state === 'saving' ? <span className={styles.spin} /> : <Icon />}</span>
              <span className={styles.name}>
                {e.itemId ? <Link to={paths.item({ id: e.itemId })}>{item?.title ?? e.name}</Link> : e.name}
                {e.message && <small>{e.message}</small>}
              </span>
              {item && <Chips items={[item]} onChange={(patch) => void change([item], patch)} />}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

const MIXED = 'mixed';

function Chips({ items, onChange }: { items: readonly Item[]; onChange: (patch: MovePatch) => void }) {
  const { papers } = useLibrary();
  const weeks = useWeekOptions(papers.find((p) => p.id === items[0]!.paperId) ?? null, items.map((i) => i.week));
  const shared = (pick: (i: Item) => string) => (items.every((i) => pick(i) === pick(items[0]!)) ? pick(items[0]!) : MIXED);
  const name = items.length === 1 ? items[0]!.title : 'all files';
  const [kind, week] = [shared((i) => i.kind), shared((i) => String(i.week ?? 'none'))];
  return (
    <span className={styles.chips}>
      <Chip label={`Type of ${name}`} value={kind} options={KIND_OPTIONS} onChange={(v) => onChange({ kind: v as ItemKind })} />
      <Chip label={`Week of ${name}`} value={week} options={weeks} onChange={(v) => onChange({ week: v === 'none' ? null : Number(v) })} />
    </span>
  );
}

/** A guess, shown as a small pill that can be changed on the spot with the device's own picker. */
function Chip({ label, value, options, onChange }: { label: string; value: string; options: readonly { value: string; label: string }[]; onChange: (value: string) => void }) {
  return (
    <span className={cx(styles.chip)}>
      <select aria-label={label} value={value} onChange={(e: ChangeEvent<HTMLSelectElement>) => onChange(e.target.value)}>
        {value === MIXED && <option value={MIXED} disabled>Mixed</option>}
        {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
      <IconDown />
    </span>
  );
}
