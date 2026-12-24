import type { Item } from '@uninote/core';
import { cx, IconButton, IconClose, IconDelete, IconMore, IconMoveTo, ListRow, Menu } from '@uninote/ui';
import { createContext, type KeyboardEvent, type MouseEvent, type ReactNode, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router';
import { paths } from '../../app/paths';
import { dragSource, dropTarget, useDragging } from './drag';
import { itemIcon, itemLabel, KIND_OPTIONS } from './kinds';
import { MoveDialog } from './MoveDialog';
import styles from './items.module.css';
import { useItemActions } from './useItemActions';
import { useItemMenu } from './useItemMenu';

interface Selection {
  ids: ReadonlySet<string>;
  /** Pressing a row picks it instead of opening it. */
  picking: boolean;
  toggle: (id: string, range?: boolean) => void;
}
const SelectionContext = createContext<Selection | null>(null);

/**
 * Wraps every list of items on a page, so that a selection can cross from one week to another.
 * `items` is everything shown, in the order it is shown.
 */
export function ItemArea({ items, children }: { items: readonly Item[]; children: ReactNode }) {
  const [ids, setIds] = useState<ReadonlySet<string>>(new Set());
  const [picking, setPicking] = useState(false);
  const last = useRef<string | null>(null);
  const [moving, setMoving] = useState(false);
  const { remove } = useItemActions();
  const area = useRef<HTMLDivElement>(null);
  const chosen = items.filter((i) => ids.has(i.id));
  const done = () => {
    setIds(new Set());
    setPicking(false);
  };
  const selection = useMemo(
    (): Selection => ({
      ids, picking,
      toggle: (id, range) => {
        const next = new Set(ids);
        const order = items.map((i) => i.id);
        const [from, to] = [order.indexOf(last.current ?? id), order.indexOf(id)];
        if (range && from >= 0) for (const between of order.slice(Math.min(from, to), Math.max(from, to) + 1)) next.add(between);
        else if (next.has(id)) next.delete(id);
        else next.add(id);
        last.current = id;
        setIds(next);
        setPicking(next.size > 0);
      },
    }),
    [ids, picking, items],
  );
  useEffect(() => {
    if (!picking) return;
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (document.querySelector('dialog[open], [role=menu]') || (e.target as Element).closest('input:not([type=checkbox]), textarea, select')) return;
      if (e.key === 'Escape') done();
      else if (e.key.toLowerCase() === 'a' && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        setIds(new Set(items.map((i) => i.id)));
      }
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [picking, items]);

  const removeAll = () => {
    void remove(chosen.map((i) => i.id), chosen.length === 1 ? chosen[0]!.title : undefined);
    done();
  };
  return (
    <SelectionContext.Provider value={selection}>
      {picking && (
        <div role="toolbar" aria-label="Selected items" className={styles.bar}>
          <IconButton icon={IconClose} label="Stop selecting" onClick={done} />
          <strong role="status">{chosen.length} selected</strong>
          <button type="button" className="u-button u-button--quiet u-button--sm" onClick={() => setIds(new Set(chosen.length < items.length ? items.map((i) => i.id) : []))}>
            {chosen.length < items.length ? 'Select all' : 'Select none'}
          </button>
          <span className={styles.gap} />
          <IconButton icon={IconMoveTo} label="Move or change type" disabled={!chosen.length} onClick={() => setMoving(true)} />
          <IconButton icon={IconDelete} label="Delete" disabled={!chosen.length} onClick={removeAll} />
        </div>
      )}
      <div ref={area}>{children}</div>
      {moving && <MoveDialog items={chosen} onClose={() => setMoving(false)} onMoved={done} />}
    </SelectionContext.Provider>
  );
}

export function ItemList({ items, detail }: { items: readonly Item[]; detail?: (item: Item) => ReactNode }) {
  return <ul className={styles.list}>{items.map((item) => <ItemRow key={item.id} item={item} detail={detail?.(item) ?? itemLabel(item)} />)}</ul>;
}

function ItemRow({ item, detail }: { item: Item; detail: ReactNode }) {
  const selection = useContext(SelectionContext)!;
  const selected = selection.ids.has(item.id);
  const menu = useItemMenu(item, { onSelect: () => selection.toggle(item.id) });
  const press = (e: MouseEvent) => {
    if (!selection.picking && !e.ctrlKey && !e.metaKey && !e.shiftKey) return;
    e.preventDefault();
    selection.toggle(item.id, e.shiftKey);
  };
  const onKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    if ((e.target as Element).closest('[role=menu], dialog')) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      const rows = [...document.querySelectorAll<HTMLElement>('[data-item] .u-row__main')].filter((r) => r.checkVisibility?.() ?? true);
      const at = rows.indexOf(e.currentTarget.querySelector<HTMLElement>('.u-row__main')!);
      const next = rows[at + (e.key === 'ArrowDown' ? 1 : -1)];
      if (!next) return;
      e.preventDefault();
      next.focus();
    } else if (e.key === 'F2') {
      e.preventDefault();
      menu.rename();
    } else if (e.key === 'Delete' && !selection.picking) {
      e.preventDefault();
      menu.remove();
    }
  };
  const drag = dragSource(() => (selected ? [...selection.ids] : [item.id]), () => item.title);
  return (
    // Shortcuts for the link inside, which is what takes focus.
    // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions
    <li data-item={item.id} className={cx(styles.row, selected && styles.selected, selection.picking && styles.picking)} onKeyDown={onKeyDown} {...drag}>
      <label className={styles.check}>
        <input
          type="checkbox" checked={selected} aria-label={`Select ${item.title}`}
          onChange={(e) => selection.toggle(item.id, (e.nativeEvent as unknown as MouseEvent).shiftKey)}
        />
      </label>
      <ListRow
        icon={itemIcon(item)} title={item.title} detail={detail}
        link={(props) => <Link to={paths.item(item)} draggable={false} onClick={press} {...props} />}
        trail={
          <Menu label={`${item.title} options`} items={menu.items}>
            <IconButton icon={IconMore} label={`More for ${item.title}`} />
          </Menu>
        }
      />
      {menu.dialogs}
    </li>
  );
}

/** While something is being dragged: every week, and every type, as places to drop it. */
export function DropStrip({ weeks, types = false }: { weeks: readonly { value: string; label: string }[]; types?: boolean }) {
  const dragging = useDragging();
  const { move } = useItemActions();
  if (!dragging) return null;
  return (
    <div className={styles.strip} aria-hidden>
      <div>
        {weeks.map((w) => (
          <span key={w.value} {...dropTarget((ids) => void move(ids, { week: w.value === 'none' ? null : Number(w.value) }))}>{w.label}</span>
        ))}
      </div>
      {types && (
        <div>
          {KIND_OPTIONS.map((k) => <span key={k.value} {...dropTarget((ids) => void move(ids, { kind: k.value }))}>{k.label}</span>)}
        </div>
      )}
    </div>
  );
}
