import type { InkPage } from '@uninote/core';
import type { PageDoc, Tape } from '@uninote/ink';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, useSearchParams } from 'react-router';
import { paths } from '../../app/paths';
import { useDb, useFiles, useLive } from '../../data';
import { type OverlayPage, type PageOverlayProps, useShownPages } from '../viewer/overlay';
import { notebookIdOf, pageIdOf } from './document';
import styles from './ink.module.css';
import { useFound } from './Marks';
import { listPages } from './notebooks';

/** What was written on a document, while it is being read. The drawing code only loads when there is something to draw. */
export default function DocumentInk({ item, pages }: PageOverlayProps) {
  const found = useLive((db) => listPages(db, notebookIdOf(item.id)), [item.id]);
  return found?.length ? <Written itemId={item.id} pages={pages} stored={found} /> : null;
}

function Written({ itemId, pages, stored }: { itemId: string; pages: PageOverlayProps['pages']; stored: InkPage[] }) {
  const shown = useShownPages(pages);
  return shown.map((page) => {
    const ink = stored.find((p) => p.id === pageIdOf(itemId, page.number));
    // The student's own pages that come right after this one, or before the first.
    const own = stored.filter((p) => !p.docPage && (Math.floor(p.position) === page.number || (page.number === 1 && p.position < 1) || (page.number === pages.total && p.position > page.number)));
    return createPortal(
      <>
        {ink && <InkOn key={ink.id} pageId={ink.id} page={page} />}
        {ink && <Found ink={ink} page={page} />}
        {own.length > 0 && (
          <Link className={styles.ownPages} to={paths.write({ id: itemId }, { at: own[0]!.id })} replace>
            {own.length === 1 ? '1 page of yours here' : `${own.length} pages of yours here`}
          </Link>
        )}
      </>,
      page.element, page.number,
    );
  });
}

/** Handwritten words that were searched for, on the page the search opened. */
function Found({ ink, page }: { ink: InkPage; page: OverlayPage }) {
  const [query] = useSearchParams();
  const boxes = useFound(ink, Number(query.get('page')) === page.number ? query.get('text') : null);
  const { width, height } = page.size;
  return boxes.map((b, i) => (
    <div key={i} className={styles.mark} data-mark style={{ left: `${(b.x / width) * 100}%`, top: `${(b.y / height) * 100}%`, width: `${(b.width / width) * 100}%`, height: `${(b.height / height) * 100}%` }} />
  ));
}

const load = () => Promise.all([import('@uninote/ink'), import('./pictures')]);

function InkOn({ pageId, page }: { pageId: string; page: OverlayPage }) {
  const db = useDb();
  const files = useFiles();
  const host = useRef<HTMLDivElement>(null);
  const [tapes, setTapes] = useState<Tape[]>([]);
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const draw = useRef<(revealed: ReadonlySet<string>) => void>(() => undefined);
  const revealed = useRef(open);
  revealed.current = open;

  useEffect(() => {
    let stopped = false;
    const stops: (() => void)[] = [];
    void (async () => {
      const [ink, { PictureBox }] = await load();
      if (stopped) return;
      const pictures = new PictureBox(db, files);
      const canvas = ink.makeCanvas(1, 1);
      canvas.setAttribute('aria-hidden', 'true');
      host.current!.append(canvas);
      stops.push(() => {
        pictures.close();
        ink.dropCanvas(canvas);
        canvas.remove();
      });
      let doc: PageDoc | undefined;
      let timer: ReturnType<typeof setTimeout> | undefined;
      stops.push(() => clearTimeout(timer));
      draw.current = (seen) => {
        if (!doc || stopped) return;
        const { width, height } = page.size;
        // As sharp as the screen, unless that would take more memory than a phone or tablet gives.
        const scale = Math.min(page.scale * Math.min(2, devicePixelRatio || 1), Math.sqrt(8e6 / (width * height)));
        [canvas.width, canvas.height] = [Math.ceil(width * scale), Math.ceil(height * scale)];
        const ctx = canvas.getContext('2d')!;
        ctx.setTransform(scale, 0, 0, scale, 0, 0);
        ink.paintAll(new ink.CanvasSurface(ctx, pictures.map), doc.all(), { dark: false, revealed: seen });
      };
      pictures.onArrive = () => draw.current(revealed.current);
      const read = async () => {
        const next = await ink.loadDoc(db, pageId);
        if (stopped) return;
        doc = next;
        pictures.need(next);
        setTapes(next.all().filter((e): e is Tape => e.kind === 'tape'));
        draw.current(revealed.current);
      };
      stops.push(db.onChange((tables) => tables.has('inkChunks') && void read().catch(console.warn)));
      // The stretched picture does while a pinch goes on.
      stops.push(watchScale(page, () => {
        clearTimeout(timer);
        timer = setTimeout(() => draw.current(revealed.current), 160);
      }));
      await read();
    })().catch((error) => console.warn('The writing on this page could not be shown.', error));
    return () => {
      stopped = true;
      for (const stop of stops) stop();
      draw.current = () => undefined;
    };
  }, [db, files, pageId, page]);
  useEffect(() => draw.current(open), [open]);

  const { width, height } = page.size;
  return (
    <div ref={host} className={styles.inkOn} data-ink-page={page.number}>
      {tapes.map((t, i) => {
        const [dx, dy] = [t.x2 - t.x1, t.y2 - t.y1];
        const long = Math.hypot(dx, dy);
        const shown = open.has(t.id);
        return (
          <button
            key={t.id} type="button" aria-pressed={shown} aria-label={`Tape ${i + 1}, ${shown ? 'lifted' : 'covering something'}`}
            onClick={() => setOpen((was) => {
              const next = new Set(was);
              if (!next.delete(t.id)) next.add(t.id);
              return next;
            })}
            style={{
              left: `${((t.x1 + dx / 2 - long / 2) / width) * 100}%`, top: `${((t.y1 + dy / 2 - t.width / 2) / height) * 100}%`,
              width: `${(long / width) * 100}%`, height: `${(t.width / height) * 100}%`, rotate: `${Math.atan2(dy, dx)}rad`,
            }}
          />
        );
      })}
    </div>
  );
}

function watchScale(page: OverlayPage, changed: () => void): () => void {
  const watcher = new ResizeObserver(changed);
  watcher.observe(page.element);
  return () => watcher.disconnect();
}
