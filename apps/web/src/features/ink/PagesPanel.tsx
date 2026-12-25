import type { InkPage, Notebook } from '@uninote/core';
import { loadDoc, renderRegion } from '@uninote/ink';
import {
  Button, cx, Dialog, IconAdd, IconButton, IconClose, IconCopy, IconDelete, IconMore, IconMoveDown, IconMoveUp, IconTurnRight, Menu, type MenuItem, useToast,
} from '@uninote/ui';
import { useEffect, useRef, useState } from 'react';
import { useDb } from '../../data';
import { placeName, useDocument } from './document';
import styles from './ink.module.css';
import { addPage, copyPage, movePage, type PaperChoice, removePage, turnPage } from './notebooks';
import { PaperPicker } from './Paper';
import type { PictureBox } from './pictures';
import { type BoardStore, useBoard } from './store';

const WIDTH = 132;

/** Every page as a small picture, to go to, reorder, copy, turn or delete. */
export function PagesPanel({ notebook, pages, store, pictures, onClose, onGo }: {
  notebook: Notebook; pages: InkPage[]; store: BoardStore; pictures: PictureBox | null; onClose: () => void; onGo: (index: number) => void;
}) {
  const db = useDb();
  const toast = useToast();
  const current = useBoard(store, (b) => b.current, 0);
  const [dragged, setDragged] = useState<number | null>(null);
  const [over, setOver] = useState<number | null>(null);
  const [adding, setAdding] = useState<{ after: number } | null>(null);
  const [version, setVersion] = useState(0);
  const list = useRef<HTMLOListElement>(null);
  const doc = useDocument();
  /** Pages of a document stay in it, in their order. */
  const fixed = (p: InkPage) => !!doc?.under.has(p.id);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const stop = db.onChange((tables) => {
      if (!tables.has('inkChunks')) return;
      clearTimeout(timer);
      timer = setTimeout(() => setVersion((v) => v + 1), 700);
    });
    return () => {
      clearTimeout(timer);
      stop();
    };
  }, [db]);
  useEffect(() => void list.current?.children[current]?.scrollIntoView({ block: 'nearest' }), [current]);

  const remove = async (page: InkPage, i: number) => {
    // What was just written must be saved before the page goes, or it could not come back.
    await store.board?.flush();
    if (pages.length === 1) await addPage(db, notebook, pages, 0);
    const undo = await removePage(db, page.id);
    toast({ text: `Page ${i + 1} deleted`, undo });
  };
  const copy = async (i: number) => {
    await store.board?.flush();
    await copyPage(db, pages, i);
  };
  return (
    <aside className={styles.pages} aria-label="Pages">
      <div className={styles.panelHead}>
        <h2>Pages</h2>
        <IconButton icon={IconAdd} label="Add a page" onClick={() => setAdding({ after: current })} />
        <IconButton icon={IconClose} label="Close pages" onClick={onClose} />
      </div>
      <ol ref={list}>
        {pages.map((p, i) => (
          <li
            key={p.id} draggable={!fixed(p)} className={cx(over === i && dragged !== null && dragged !== i && styles.over)}
            onDragStart={(e) => {
              e.dataTransfer.effectAllowed = 'move';
              setDragged(i);
            }}
            onDragOver={(e) => {
              if (dragged === null) return;
              e.preventDefault();
              setOver(i);
            }}
            onDrop={(e) => {
              if (dragged === null) return;
              e.preventDefault();
              void movePage(db, pages, dragged, i);
            }}
            onDragEnd={() => {
              setDragged(null);
              setOver(null);
            }}
          >
            <button type="button" aria-current={i === current ? 'page' : undefined} aria-label={placeName(pages, i, doc).replace(/ of \d+$/, '')} onClick={() => onGo(i)}>
              <Thumb page={p} store={store} pictures={pictures} version={version} />
            </button>
            <div>
              <span>{doc ? (p.docPage ?? 'Yours') : i + 1}</span>
              <Menu
                label={placeName(pages, i, doc)}
                items={[
                  { label: 'Add a page after', icon: IconAdd, onSelect: () => setAdding({ after: i }) },
                  ...(fixed(p) ? [] : [{ label: 'Copy page', icon: IconCopy, onSelect: () => void copy(i) }]),
                  { label: 'Turn page', icon: IconTurnRight, onSelect: () => void turnPage(db, notebook, p) },
                  ...(fixed(p) ? [] : [
                  { label: 'Move up', icon: IconMoveUp, disabled: i === 0, onSelect: () => void movePage(db, pages, i, i - 1) },
                  { label: 'Move down', icon: IconMoveDown, disabled: i === pages.length - 1, onSelect: () => void movePage(db, pages, i, i + 1) },
                  'line' as const,
                  { label: 'Delete page', icon: IconDelete, onSelect: () => void remove(p, i) },
                  ] satisfies MenuItem[]),
                ]}
              >
                <IconButton icon={IconMore} label={`More for ${doc ? placeName(pages, i, doc).replace(/ of \d+$/, '').toLowerCase() : `page ${i + 1}`}`} />
              </Menu>
            </div>
          </li>
        ))}
      </ol>
      {adding && <AddPage notebook={notebook} pages={pages} after={adding.after} onClose={() => setAdding(null)} onAdded={onGo} />}
    </aside>
  );
}

export function AddPage({ notebook, pages, after, onClose, onAdded }: { notebook: Notebook; pages: InkPage[]; after: number; onClose: () => void; onAdded: (index: number) => void }) {
  const db = useDb();
  const doc = useDocument();
  const like = pages[after] ?? pages[0];
  const [look, setLook] = useState<PaperChoice>({ template: like?.template ?? notebook.template, colour: like?.colour ?? notebook.colour, landscape: !!like && like.width > like.height });
  return (
    <Dialog
      open wide onClose={onClose} title={`Add a page after ${doc ? placeName(pages, after, doc).replace(/ of \d+$/, '').toLowerCase() : `page ${after + 1}`}`}
      onSubmit={() => void addPage(db, notebook, pages, after, look).then(() => {
        onClose();
        // Once the new page has reached the screen.
        setTimeout(() => onAdded(after + 1), 120);
      })}
      footer={<><Button onClick={onClose}>Cancel</Button><Button type="submit" variant="primary">Add page</Button></>}
    >
      <div className={styles.form}><PaperPicker value={look} onChange={setLook} /></div>
    </Dialog>
  );
}

function Thumb({ page, store, pictures, version }: { page: InkPage; store: BoardStore; pictures: PictureBox | null; version: number }) {
  const db = useDb();
  const host = useRef<HTMLSpanElement>(null);
  const [seen, setSeen] = useState(false);
  const drawn = useRef({ size: -1, look: '' });
  const paper = useDocument();
  const { id, template, colour, width, height, turned } = page;
  const latest = useRef(page);
  latest.current = page;
  useEffect(() => {
    const watcher = new IntersectionObserver(([e]) => setSeen(!!e?.isIntersecting), { rootMargin: '200px' });
    watcher.observe(host.current!);
    return () => watcher.disconnect();
  }, []);
  useEffect(() => {
    if (!seen) return;
    let stopped = false;
    void (async () => {
      const look = [template, colour, width, height].join();
      const open = store.board?.doc(id);
      if (look === drawn.current.look && (!open || open.size === drawn.current.size)) return;
      const doc = open ?? (await loadDoc(db, id));
      const across = turned % 180 ? (WIDTH * width) / height : WIDTH;
      const scale = (across / width) * Math.min(2, devicePixelRatio || 1);
      const area = { x: 0, y: 0, width, height };
      const image = await paper?.picture(latest.current, area, scale);
      if (stopped || !host.current) return;
      drawn.current = { size: doc.size, look };
      const canvas = renderRegion(doc.all(), { template, colour, width, height }, area, scale, { ...(pictures ? { pictures: pictures.map } : {}), under: image ? { image, area } : null });
      host.current.replaceChildren(canvas);
    })().catch((e) => console.warn('A small picture of a page could not be drawn.', e));
    return () => void (stopped = true);
  }, [seen, version, db, id, template, colour, width, height, turned, store, pictures, paper]);
  const [w, h] = turned % 180 ? [height, width] : [width, height];
  return <span ref={host} className={styles.thumb} style={{ aspectRatio: `${w} / ${h}`, '--turn': `${turned}deg`, '--inner': `${(width / w) * 100}%` } as React.CSSProperties} />;
}
