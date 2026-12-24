import type { FileRecord, Item } from '@uninote/core';
import type { TextUnit } from '../search/text/store';
import type { OverlayPages } from './overlay';

/** Where a link, or the last visit, wants the document to open. */
export interface Target {
  page: number | null;
  /** Words on that page to scroll to and pick out. */
  text: string | null;
  /** Changes each time, so that the same link can be followed twice. */
  key: string;
}

/** What a viewer can do. The controls around it work only through this. */
export interface Controls {
  unit: TextUnit;
  total: number;
  goTo?: (page: number) => void;
  /** Multiplies the size. Undefined goes back to the size it opened at. */
  zoom?: (by?: number) => void;
  /** Looks for text. `step` moves between matches, and 0 starts again. */
  find?: (query: string, step: -1 | 0 | 1) => void;
  endFind?: () => void;
  /** Where other features can draw on the pages. */
  overlay?: OverlayPages;
}

/** What a viewer tells the page around it. */
export interface Bar {
  ready: (controls: Controls) => void;
  page: (page: number) => void;
  size: (percent: number) => void;
  found: (result: { at: number; count: number }) => void;
}

export interface ViewerProps {
  blob: Blob;
  file: FileRecord;
  item: Item;
  target: Target;
  bar: Bar;
  onDownload: () => void;
}
