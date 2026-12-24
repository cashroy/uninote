import type { FileRecord, Item } from '@uninote/core';
import { useEffect, useState } from 'react';

/**
 * A place to draw on top of each page of a PDF or slide show, without changing the file.
 *
 * A feature adds `pageOverlays` to its description (see `app/feature.ts`). Its component is mounted once
 * for an open document and is given `pages`, which says which pages are on screen and hands over an
 * element for each. Nothing here knows what is drawn.
 */
export interface PageOverlayProps {
  item: Item;
  file: FileRecord;
  pages: OverlayPages;
}

export interface OverlayPage {
  /** Counts from 1. */
  readonly number: number;
  /**
   * Covers the page exactly, above its text and links, and follows it when it moves or changes size. Put
   * anything inside. It lets presses through to the document: give what should catch them
   * `pointer-events: auto`. It is emptied and removed when the page is hidden.
   */
  readonly element: HTMLElement;
  /** Size in points (1/72 inch), as the page is shown, so a page that is turned has these swapped. Never changes with zoom. */
  readonly size: { readonly width: number; readonly height: number };
  /** Screen pixels for one point, now. */
  readonly scale: number;
  /**
   * Where the page's top left corner is in the window, now, in screen pixels. It changes with every scroll, so read
   * it when it is needed: `(event.clientX - offset.x) / scale` is a place on the page in points.
   */
  readonly offset: { readonly x: number; readonly y: number };
}

export interface OverlayEvents {
  /** On screen, or about to be. */
  shown?: (page: OverlayPage) => void;
  /** Gone from the screen, or the document closed. Save what is needed now: the element goes next. */
  hidden?: (page: OverlayPage) => void;
  /** `scale` changed. The element already has its new size. During a pinch this comes once a frame. */
  zoomed?: (page: OverlayPage) => void;
}

export interface OverlayPages {
  readonly unit: 'page' | 'slide';
  readonly total: number;
  /** Starts telling. Pages already on screen are told at once. Returns a function that stops it. */
  watch: (events: OverlayEvents) => () => void;
}

/** The pages on screen, for drawing into with `createPortal(…, page.element)`. */
export function useShownPages(pages: OverlayPages): readonly OverlayPage[] {
  const [shown, setShown] = useState<readonly OverlayPage[]>([]);
  useEffect(() => {
    const stop = pages.watch({
      shown: (page) => setShown((all) => [...all, page].sort((a, b) => a.number - b.number)),
      hidden: (page) => setShown((all) => all.filter((p) => p !== page)),
    });
    return () => {
      stop();
      setShown([]);
    };
  }, [pages]);
  return shown;
}

class Mount implements OverlayPage {
  readonly element = document.createElement('div');
  scale = 1;
  readonly number: number;
  readonly source: HTMLElement;
  readonly size: OverlayPage['size'];
  constructor(number: number, source: HTMLElement, size: OverlayPage['size']) {
    this.number = number;
    this.source = source;
    this.size = size;
    this.element.dataset.overlayPage = String(number);
    this.element.style.cssText = 'position:absolute;pointer-events:none;';
  }
  get offset() {
    const { left, top } = this.source.getBoundingClientRect();
    return { x: left, y: top };
  }
}

/**
 * Keeps an element over each page on screen. They live beside the pages, not in them, because PDF.js
 * empties a page whenever it draws it again. Does nothing until something watches.
 */
export function hostOverlays({ area, unit, elements, sizeOf }: {
  /** The scrolling element. It must be positioned. */
  area: HTMLElement;
  unit: OverlayPages['unit'];
  /** The element of each page, in order. */
  elements: readonly HTMLElement[];
  /** In points. */
  sizeOf: (page: number) => OverlayPage['size'] | Promise<OverlayPage['size']>;
}): { pages: OverlayPages; close: () => void } {
  const watchers = new Set<OverlayEvents>();
  const mounts = new Map<HTMLElement, Mount>();
  const near = new Set<Element>();
  let stop: (() => void) | undefined;

  const start = () => {
    let running = true;
    const layer = document.createElement('div');
    layer.dataset.pageOverlays = '';
    // Find looks in the document only.
    layer.dataset.nofind = '';
    layer.style.cssText = 'position:absolute;top:0;left:0;width:0;height:0;';
    area.append(layer);

    /** Moves an element over its page. True when the scale changed. */
    const place = (m: Mount) => {
      const [page, box] = [m.source.getBoundingClientRect(), area.getBoundingClientRect()];
      if (!page.width) return false;
      Object.assign(m.element.style, {
        left: `${page.left - box.left - area.clientLeft + area.scrollLeft}px`, top: `${page.top - box.top - area.clientTop + area.scrollTop}px`,
        width: `${page.width}px`, height: `${page.height}px`,
      });
      const scale = page.width / m.size.width;
      if (Math.abs(scale - m.scale) < 1e-4) return false;
      m.scale = scale;
      return true;
    };
    const placeAll = () => {
      for (const m of mounts.values()) if (place(m)) for (const w of [...watchers]) w.zoomed?.(m);
    };
    // Tells before the next paint, so what is drawn never lags behind its page.
    const resized = new ResizeObserver(placeAll);
    // A page in the middle moves when the area gets narrower, even if its own size stays the same.
    resized.observe(area);
    for (const child of area.children) if (child !== layer) resized.observe(child);

    const hide = (source: HTMLElement) => {
      const m = mounts.get(source);
      if (!m) return;
      mounts.delete(source);
      resized.unobserve(source);
      for (const w of [...watchers]) w.hidden?.(m);
      m.element.remove();
    };
    const show = async (source: HTMLElement) => {
      const number = elements.indexOf(source) + 1;
      const size = await sizeOf(number);
      if (!running || !near.has(source) || mounts.has(source)) return;
      const m = new Mount(number, source, size);
      mounts.set(source, m);
      place(m);
      layer.append(m.element);
      resized.observe(source);
      for (const w of [...watchers]) w.shown?.(m);
    };
    const seen = new IntersectionObserver((entries) => {
      for (const { target, isIntersecting } of entries) {
        if (isIntersecting) {
          near.add(target);
          show(target as HTMLElement).catch((error) => console.warn('This page cannot be drawn on.', error));
        } else {
          near.delete(target);
          hide(target as HTMLElement);
        }
      }
    }, { root: area, rootMargin: '25%' });
    for (const e of elements) seen.observe(e);

    stop = () => {
      stop = undefined;
      running = false;
      seen.disconnect();
      near.clear();
      for (const source of [...mounts.keys()]) hide(source);
      resized.disconnect();
      layer.remove();
    };
  };

  return {
    pages: {
      unit, total: elements.length,
      watch(events) {
        const mine = { ...events };
        watchers.add(mine);
        if (stop) for (const m of mounts.values()) mine.shown?.(m);
        else start();
        return () => {
          watchers.delete(mine);
          if (!watchers.size) stop?.();
        };
      },
    },
    close: () => stop?.(),
  };
}
