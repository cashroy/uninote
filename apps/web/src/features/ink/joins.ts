import type { Item } from '@uninote/core';
import { type Board, bounds, type Element, grow, type Rect, renderRegion, strokesForReading, unionAll } from '@uninote/ink';
import type { Icon } from '@uninote/ui';

/**
 * Where milestone 12b connects: turning a selection into text or LaTeX, or into a card. Add an entry
 * here and it shows in the menu on every selection. There are none yet, so nothing shows.
 */
export interface SelectionAction {
  id: string;
  label: string;
  icon: Icon;
  run: (selection: Selected) => void | Promise<void>;
}
export const SELECTION_ACTIONS: SelectionAction[] = [];

export interface Selected {
  item: Item;
  pageId: string;
  elements: readonly Element[];
  /** The part of the page they cover, in points. */
  area: Rect;
  /** For a handwriting reader that takes strokes: x, y and time in milliseconds. */
  strokes: { x: number[]; y: number[]; t: number[] }[];
  /** For one that takes a picture, or for the front of a card. */
  picture: (scale?: number) => HTMLCanvasElement;
  /** Put something on the page in their place, or beside them, as one step to undo. */
  board: Board;
}

export function selected(board: Board, item: Item): Selected | null {
  const s = board.selection;
  const doc = s && board.doc(s.pageId);
  if (!s || !doc) return null;
  const area = grow(unionAll(s.elements.map(bounds))!, 6);
  const ids = new Set(s.ids);
  return {
    item, pageId: s.pageId, elements: s.elements, area, board,
    strokes: strokesForReading(doc, area).filter((r) => ids.has(r.id)),
    picture: (scale = 3) => renderRegion(s.elements, { template: 'blank', colour: 'white', width: area.width, height: area.height }, area, scale),
  };
}
