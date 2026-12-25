import type { InkPage } from '@uninote/core';
import { type HandOptions, Pad, type Rect } from '@uninote/ink';
import { Button, IconBack, IconButton, IconClose, IconDown, IconNext } from '@uninote/ui';
import { useEffect, useRef, useState } from 'react';
import { useDocument } from './document';
import styles from './ink.module.css';
import type { PictureBox } from './pictures';
import { type BoardStore, useBoard, useFollow } from './store';

const LINE = 24;
const MARGIN = 60;

export interface ZoomSpot {
  pageId: string;
  area: Rect;
}

/** Write large at the bottom of the screen, and it lands small and neat on the page. */
export function ZoomBox({ pages, hand, store, pictures, onMove, onClose }: {
  pages: InkPage[]; hand: HandOptions; store: BoardStore; pictures: PictureBox | null; onMove: (spot: ZoomSpot | null) => void; onClose: () => void;
}) {
  const [pageId] = useState(() => pages[store.board?.current ?? 0]?.id);
  const page = pages.find((p) => p.id === pageId);
  const host = useRef<HTMLDivElement>(null);
  const pad = useRef<Pad | null>(null);
  const reached = useRef(0);
  const [size, setSize] = useState({ width: 220, height: 48 });
  const [spot, setSpot] = useState(() => {
    const at = store.board?.middle();
    return { x: MARGIN, y: at && at.pageId === pageId ? Math.max(48, Math.round(at.y / LINE) * LINE) : 72 };
  });
  const open = useBoard(store, (b) => !!pageId && !!b.doc(pageId), false);
  const area: Rect = { ...spot, ...size };
  const move = (dx: number, down = 0) => {
    if (!page) return;
    setSpot((s) => {
      // Past the right-hand side, carry on at the start of the next line.
      const wrap = down || s.x + dx >= page.width - 24;
      const y = Math.max(0, s.y + (wrap ? LINE : 0));
      return wrap ? { x: MARGIN, y: page && y + size.height > page.height ? s.y : y } : { x: Math.max(0, s.x + dx), y: s.y };
    });
  };
  const doc = useDocument();
  const latest = useRef({ area, move, hand });
  latest.current = { area, move, hand };

  useEffect(() => {
    const el = host.current!;
    const watcher = new ResizeObserver(() => {
      const { width, height } = el.getBoundingClientRect();
      // About two and a half times the size it is on the page.
      const across = Math.min(260, Math.max(120, width / 3.4));
      if (width && height) setSize({ width: across, height: (across * height) / width });
    });
    watcher.observe(el);
    return () => watcher.disconnect();
  }, []);
  useEffect(() => {
    const doc = open && pageId ? store.board?.doc(pageId) : undefined;
    if (!doc || !page) return;
    const made = new Pad(host.current!, doc, { hand: latest.current.hand, area: latest.current.area, paper: page, touch: 'writing', ...(pictures ? { pictures: pictures.map } : {}) }, {
      done: () => {
        store.board?.noteStep(page.id);
        const { area: now, move: go } = latest.current;
        // Written past three quarters: move along, leaving a little of the last word in sight.
        if (reached.current > now.x + now.width * 0.78) setTimeout(() => go(now.width * 0.6), 250);
        reached.current = 0;
      },
      moved: (p) => (reached.current = Math.max(reached.current, p.x)),
      select: () => undefined, type: () => undefined, tape: () => undefined, refused: () => undefined,
    });
    pad.current = made;
    return () => {
      pad.current = null;
      made.destroy();
    };
  }, [open, pageId, page, pictures, store]);
  useEffect(() => {
    pad.current?.update({ area: { ...spot, ...size }, hand });
    if (pageId) onMove({ pageId, area: { ...spot, ...size } });
  }, [spot, size, hand, pageId, onMove]);
  // The document underneath, a little beyond the edges so that moving along does not flash.
  useEffect(() => {
    if (!page || !doc?.under.has(page.id)) return;
    const stop = new AbortController();
    const wide = { x: Math.max(0, spot.x - size.width), y: Math.max(0, spot.y - size.height), width: 0, height: 0 };
    wide.width = Math.min(page.width, spot.x + size.width * 2) - wide.x;
    wide.height = Math.min(page.height, spot.y + size.height * 2) - wide.y;
    if (wide.width <= 0 || wide.height <= 0) return;
    const across = host.current!.getBoundingClientRect().width * Math.min(2, devicePixelRatio || 1);
    doc.picture(page, wide, across / size.width, { signal: stop.signal }).then((image) => {
      if (image && !stop.signal.aborted) pad.current?.update({ under: { image, area: wide } });
    }, (error) => console.warn('The page could not be shown in the zoom box.', error));
    return () => stop.abort();
  }, [doc, page, spot, size, open]);
  useEffect(() => () => onMove(null), [onMove]);

  return (
    <section aria-label="Zoom box" className={styles.zoomBox}>
      <div className={styles.zoomHead}>
        <span>Write here</span>
        <IconButton icon={IconBack} label="Back a little" onClick={() => move(-size.width * 0.5)} />
        <IconButton icon={IconNext} label="Along a little" onClick={() => move(size.width * 0.5)} />
        <Button size="sm" icon={IconDown} onClick={() => move(0, 1)}>Next line</Button>
        <IconButton icon={IconClose} label="Close the zoom box" onClick={onClose} />
      </div>
      <div ref={host} className={styles.pad} />
    </section>
  );
}

/** Shows on the page which part the zoom box is over. */
export function ZoomMark({ store, at }: { store: BoardStore; at: ZoomSpot }) {
  const board = useFollow(store);
  if (!board?.pageCount) return null;
  const b = board.screenBox(at.pageId, at.area);
  return <div className={styles.zoomMark} style={{ transform: `translate(${b.x}px, ${b.y}px)`, width: b.width, height: b.height }} />;
}
