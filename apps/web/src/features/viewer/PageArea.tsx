import { cx } from '@uninote/ui';
import { type CSSProperties, type ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import type { TextUnit } from '../search/text/store';
import { findAll, findPassage, mark, reveal, unmark } from './domText';
import { hostOverlays } from './overlay';
import type { Bar, Target } from './types';
import { usePinch } from './usePinch';
import styles from './viewer.module.css';

const MIN = 0.5;
const MAX = 4;

/**
 * The scrolling area for everything that is drawn as normal page content: Word, slides, sheets, text and
 * notes. It handles page numbers, zoom, find and opening at a passage. Content marks its pages with
 * `data-page`, and uses `var(--zoom)` for its size.
 */
export function PageArea({ unit, total, ready, target, bar, partText, children, className, zoomable = true, findable = true, pageSize }: {
  unit: TextUnit;
  total: number;
  /** Whether the content is in the page yet. */
  ready: boolean;
  target: Target;
  bar: Bar;
  /** For content that is not split into `data-page` sections: the words a page starts with. */
  partText?: (page: number) => string | undefined;
  children: ReactNode;
  className?: string;
  zoomable?: boolean;
  findable?: boolean;
  /** In points, when other features may draw on the pages. The parts drawn on are marked `data-paper`. */
  pageSize?: { width: number; height: number };
}) {
  const area = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(1);
  const zoomNow = useRef(1);
  const search = useRef<{ query: string; ranges: Range[]; at: number }>({ query: '', ranges: [], at: 0 });
  const parts = useRef(partText);
  parts.current = partText;

  const zoomTo = useCallback((next: number, at?: [number, number]) => {
    const el = area.current;
    if (!el) return;
    const z = Math.min(MAX, Math.max(MIN, next));
    const by = z / zoomNow.current;
    if (by === 1) return;
    zoomNow.current = z;
    // Keeps what is under the fingers, or the middle, where it is.
    const box = el.getBoundingClientRect();
    const [x, y] = at ? [at[0] - box.left, at[1] - box.top] : [el.clientWidth / 2, el.clientHeight / 2];
    const [left, top] = [(el.scrollLeft + x) * by - x, (el.scrollTop + y) * by - y];
    el.style.setProperty('--zoom', String(z));
    el.scrollTo({ left, top, behavior: 'instant' });
    setZoom(z);
    bar.size(Math.round(z * 100));
  }, [bar]);
  usePinch(area, (by, at) => zoomable && zoomTo(zoomNow.current * by, at));

  const goTo = useCallback((page: number) => {
    const el = area.current;
    if (!el) return;
    const section = el.querySelector(`[data-page="${page}"]`);
    // The last pages may be too short to scroll to the top, so say which was asked for.
    if (section) requestAnimationFrame(() => bar.page(page));
    if (section) section.scrollIntoView({ block: 'start' });
    else if (page <= 1) el.scrollTo({ top: 0 });
    else {
      const text = parts.current?.(page);
      const range = text && findPassage(el, text);
      if (range) reveal(range, el);
    }
  }, [bar]);

  useEffect(() => {
    if (!ready) return;
    const el = area.current!;
    const step = (query: string, by: -1 | 0 | 1) => {
      const s = search.current;
      if (query !== s.query || by === 0) {
        s.ranges = findAll(el, query);
        s.query = query;
        // From what is on screen, not from the top.
        const top = el.getBoundingClientRect().top;
        s.at = Math.max(0, s.ranges.findIndex((r) => r.getBoundingClientRect().bottom > top));
      } else if (s.ranges.length) {
        s.at = (s.at + by + s.ranges.length) % s.ranges.length;
      }
      const now = s.ranges[s.at];
      mark(s.ranges, now);
      if (now) reveal(now, el);
      bar.found({ at: s.ranges.length ? s.at + 1 : 0, count: s.ranges.length });
    };
    const overlay = pageSize && hostOverlays({ area: el, unit: 'slide', elements: [...el.querySelectorAll<HTMLElement>('[data-paper]')], sizeOf: () => pageSize });
    bar.ready({
      unit, total, goTo, ...(overlay ? { overlay: overlay.pages } : {}),
      ...(zoomable ? { zoom: (by?: number) => zoomTo(by ? zoomNow.current * by : 1) } : {}),
      ...(findable ? {
        find: step,
        endFind: () => {
          search.current = { query: '', ranges: [], at: 0 };
          unmark();
        },
      } : {}),
    });
    return () => {
      overlay?.close();
      unmark();
    };
  }, [ready, unit, total, bar, goTo, zoomTo, zoomable, findable, pageSize]);

  // Open where the link says. Sizes settle a moment after the content arrives, so it waits for a frame.
  useEffect(() => {
    if (!ready || (!target.page && !target.text)) return;
    const frame = requestAnimationFrame(() => {
      const el = area.current;
      if (!el) return;
      if (target.page) goTo(target.page);
      if (!target.text) return;
      const inside = (target.page && el.querySelector(`[data-page="${target.page}"]`)) || el;
      const range = findPassage(inside, target.text) ?? findPassage(el, target.text);
      if (!range) return;
      mark([], range);
      reveal(range, el);
    });
    return () => cancelAnimationFrame(frame);
  }, [ready, target, goTo]);

  useEffect(() => {
    const el = area.current;
    if (!ready || !el) return;
    let frame = 0;
    const look = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const line = el.getBoundingClientRect().top + el.clientHeight * 0.4;
        let page = 1;
        for (const s of el.querySelectorAll<HTMLElement>('[data-page]')) {
          if (s.getBoundingClientRect().top > line) break;
          page = Number(s.dataset.page);
        }
        if (el.scrollTop + el.clientHeight >= el.scrollHeight - 4 && el.scrollTop > 0 && el.querySelector('[data-page]')) page = total;
        bar.page(page);
      });
    };
    el.addEventListener('scroll', look, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      el.removeEventListener('scroll', look);
    };
  }, [ready, bar, total]);

  return (
    // Focusable so that the arrow keys and Page Down scroll it.
    // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
    <div ref={area} tabIndex={0} role="region" aria-label="Document" className={cx(styles.scroll, className)} style={{ '--zoom': zoom } as CSSProperties}>
      {children}
    </div>
  );
}
