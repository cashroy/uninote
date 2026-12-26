import { type Board, type Element, transformed } from '@uninote/ink';
import { IconButton, IconColour, IconCopy, IconDelete, IconMore, Menu, type MenuItem } from '@uninote/ui';
import { type CSSProperties, useEffect, useState } from 'react';
import { copyElements } from './clipboard';
import { INKS } from './colours';
import styles from './ink.module.css';
import type { SelectionAction } from './joins';
import { Swatches } from './Panel';
import { type BoardStore, useFollow } from './store';

export function recolour(board: Board, colour: string) {
  board.editSelection((e): Element => (e.kind === 'stroke' ? { ...e, style: { ...e.style, colour } } : e.kind === 'text' || e.kind === 'tape' ? { ...e, colour } : e));
}
export function resize(board: Board, scale: number) {
  const s = board.selection;
  if (!s) return;
  // About the middle, so it grows where it is.
  const boxes = s.elements.map((e) => (e.kind === 'stroke' ? { x: e.points[0]!, y: e.points[1]! } : e.kind === 'tape' ? { x: e.x1, y: e.y1 } : { x: e.x, y: e.y }));
  const [fromX, fromY] = [boxes.reduce((t, b) => t + b.x, 0) / boxes.length, boxes.reduce((t, b) => t + b.y, 0) / boxes.length];
  board.editSelection((e) => transformed(e, { dx: 0, dy: 0, scale, fromX, fromY }));
}
export const nudge = (board: Board, dx: number, dy: number) => board.editSelection((e) => transformed(e, { dx, dy, scale: 1, fromX: 0, fromY: 0 }));

/** A box around what is selected, with what can be done to it. */
export function SelectionBox({ store, actions, onCopied }: { store: BoardStore; actions: readonly SelectionAction[]; onCopied: () => void }) {
  const board = useFollow(store, (b) => !!b.selection);
  const [colours, setColours] = useState(false);
  const s = board?.selection;
  const any = !!s;
  useEffect(() => {
    if (!any) setColours(false);
  }, [any]);
  if (!board || !s) return null;
  const { x, y, width, height } = s.box;
  const other = s.elements.every((e) => e.layer === 1) ? 0 : 1;
  const selected = { pageId: s.pageId, elements: s.elements, board };
  const extra = actions.filter((a) => a.fits(selected));
  const more: MenuItem[] = [
    { label: 'Duplicate', keys: 'mod+d', onSelect: () => board.paste(s.elements) },
    {
      label: 'Cut', keys: 'mod+x', onSelect: () => {
        copyElements(s.elements);
        board.deleteSelection();
      },
    },
    { label: 'Bigger', onSelect: () => resize(board, 1.15) },
    { label: 'Smaller', onSelect: () => resize(board, 1 / 1.15) },
    { label: other ? 'Move to the Extra layer' : 'Move to the Notes layer', onSelect: () => board.editSelection((e) => ({ ...e, layer: other })) },
    ...(extra.length ? ['line' as const] : []),
    ...extra.map((a): MenuItem => ({ label: a.label, icon: a.icon, onSelect: () => a.run(selected) })),
  ];
  return (
    <>
      <div className={styles.selected} style={{ transform: `translate(${x - 8}px, ${y - 8}px)`, width: width + 16, height: height + 16 }}><span /></div>
      <div className={styles.selectionBar} role="toolbar" aria-label="Selection" style={{ '--x': `${x + width / 2}px`, '--above': `${y - 8}px`, '--below': `${y + height + 8}px` } as CSSProperties} data-under={y < 72 || undefined}>
        <IconButton icon={IconColour} label="Change colour" aria-expanded={colours} onClick={() => setColours(!colours)} />
        <IconButton icon={IconCopy} label="Copy" keys="mod+c" onClick={() => {
          copyElements(s.elements);
          onCopied();
        }} />
        <IconButton icon={IconDelete} label="Delete" keys="Del" onClick={() => board.deleteSelection()} />
        <Menu label="More for this" items={more}><IconButton icon={IconMore} label="More for this" /></Menu>
        {colours && <Swatches label="Colour" colours={INKS} value={null} onChange={(c) => recolour(board, c)} />}
      </div>
    </>
  );
}
