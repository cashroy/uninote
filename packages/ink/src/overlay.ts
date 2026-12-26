import type { PageDoc } from './doc';
import type { HandOptions } from './hand';
import type { Pictures } from './paint';
import { Pad } from './pad';
import type { ElementId, Point, Rect, Stroke, Tape, TextBox } from './types';

/**
 * Writing on top of a document page. The viewer owns the document, its scrolling and its zoom. For
 * each page on screen it gives an empty element that covers that page exactly, and calls `resized`
 * when that element changes size. Nothing in the document is changed.
 *
 *   const overlay = createOverlay({ host, page: { width: 960, height: 540 }, doc, options, on });
 *   ...
 *   overlay.destroy();
 */
export interface OverlaySpec {
  /** Positioned over the page, the same shape as the page. The overlay fills it. */
  host: HTMLElement;
  /** The document page's own size, in points. Ink is stored in these, so zoom never changes it. */
  page: { width: number; height: number };
  /** The writing for this page, from `PageSession.open(db, inkPage.id)`. */
  doc: PageDoc;
  options: HandOptions;
  pictures?: Pictures;
  revealed?: ReadonlySet<ElementId>;
  readOnly?: boolean;
  on: {
    done: () => void;
    select: (ids: ElementId[]) => void;
    type: (at: Point, existing: TextBox | null) => void;
    tape: (tape: Tape) => void;
    refused: (why: 'locked' | 'hidden') => void;
  };
}
export interface Overlay {
  update(next: Partial<Pick<OverlaySpec, 'options' | 'pictures' | 'revealed' | 'readOnly'>>): void;
  resized(): void;
  destroy(): void;
}

export function createOverlay({ host, page, doc, options, on, ...rest }: OverlaySpec): Overlay {
  const pad = new Pad(host, doc, { hand: options, area: { x: 0, y: 0, ...page }, paper: null, touch: 'over', ...rest }, on);
  return {
    update: ({ options: hand, ...next }) => pad.update({ ...next, ...(hand ? { hand } : {}) }),
    resized: () => pad.update({}),
    destroy: () => pad.destroy(),
  };
}

/** What was being written at a moment in a recording, nearest first. For "tap a word to hear it", use `element.at`. */
export function writtenAt(doc: PageDoc, moment: number, within = 5000): Stroke[] {
  return doc.all()
    .filter((e): e is Stroke => e.kind === 'stroke' && Math.abs(e.at - moment) <= within)
    .sort((a, b) => Math.abs(a.at - moment) - Math.abs(b.at - moment));
}

/** The first and last moments anything was put on the page, for lining a page up with a recording. */
export function span(doc: PageDoc): { from: number; to: number } | null {
  const all = doc.all();
  return all.length ? { from: all[0]!.at, to: all.at(-1)!.at } : null;
}

/** A question made from a strip of tape: the part of the page around it, and the part it hides. */
export interface TapeCard {
  tape: ElementId;
  /** Draw this area with the tape on for the front, and with it revealed for the back. */
  area: Rect;
}
export function tapeCards(doc: PageDoc, page: { width: number; height: number }): TapeCard[] {
  return doc.all().filter((e): e is Tape => e.kind === 'tape').map((t) => {
    const middle = (t.y1 + t.y2) / 2;
    const half = Math.max(48, t.width * 1.6, Math.abs(t.y2 - t.y1) / 2 + t.width);
    const y = Math.max(0, middle - half);
    return { tape: t.id, area: { x: 0, y, width: page.width, height: Math.min(page.height, middle + half) - y } };
  });
}

/** Writing in the plain form that handwriting readers take: one list of x, y and time for each stroke. */
export function strokesForReading(doc: PageDoc, area?: Rect): { id: ElementId; x: number[]; y: number[]; t: number[] }[] {
  const list = area ? doc.near(area) : doc.all();
  return list.filter((e): e is Stroke => e.kind === 'stroke' && e.style.tool !== 'highlighter').map((e) => {
    const out = { id: e.id, x: [] as number[], y: [] as number[], t: [] as number[] };
    for (let i = 0; i < e.points.length; i += 6) {
      out.x.push(e.points[i]!);
      out.y.push(e.points[i + 1]!);
      out.t.push(e.at + e.points[i + 5]!);
    }
    return out;
  });
}
