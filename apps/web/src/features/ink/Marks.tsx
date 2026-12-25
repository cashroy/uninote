import type { Database, InkPage } from '@uninote/core';
import type { Rect } from '@uninote/ink';
import { useEffect, useState } from 'react';
import { useDb } from '../../data';
import { wordsOf } from '../search/words';
import styles from './ink.module.css';
import { type BoardStore, useFollow } from './store';

/** Where the words that were searched for are on a page: typed ones exactly, and handwritten ones as near as can be told. */
export async function findOnPage(db: Database, page: InkPage, passage: string): Promise<Rect[]> {
  const wanted = wordsOf(passage);
  if (!wanted.length) return [];
  const { bounds, grow, loadDoc, placeWords, writing } = await import('@uninote/ink');
  const doc = await loadDoc(db, page.id);
  const typed = doc.all().flatMap((e) => {
    const words = e.kind === 'text' ? wordsOf(e.text) : e.kind === 'link' ? wordsOf(e.label) : [];
    return words.some((_, i) => wanted.every((w, j) => words[i + j] === w)) ? [grow(bounds(e), 4)] : [];
  });
  // A word can hold several, such as `e.g.` or `x^2`.
  const ink = placeWords(page.reading?.text ?? '', writing(doc), page).flatMap((w) => wordsOf(w.text).map((text) => ({ text, box: w.box })));
  const found = ink.flatMap((_, i) => (wanted.every((w, j) => ink[i + j]?.text === w) ? ink.slice(i, i + wanted.length).map((w) => grow(w.box, 4)) : []));
  const all = [...typed, ...found];
  return all.filter((b, i) => all.findIndex((o) => o.x === b.x && o.y === b.y && o.width === b.width) === i);
}

export function useFound(page: InkPage | undefined, passage: string | null): Rect[] {
  const db = useDb();
  const [found, setFound] = useState<Rect[]>([]);
  useEffect(() => {
    setFound([]);
    if (!page || !passage) return;
    let stopped = false;
    void findOnPage(db, page, passage).then((boxes) => !stopped && setFound(boxes), (e) => console.warn('The words could not be marked.', e));
    return () => void (stopped = true);
    // Only when something else is searched for, not each time the page is saved.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [db, page?.id, passage]);
  return found;
}

/** Picks the words out on the pages being written on. */
export function Marks({ store, pageId, boxes }: { store: BoardStore; pageId: string; boxes: Rect[] }) {
  const board = useFollow(store);
  if (!board?.toBoard(pageId, { x: 0, y: 0 })) return null;
  return boxes.map((box, i) => {
    const b = board.screenBox(pageId, box);
    return <div key={i} className={styles.mark} data-mark style={{ transform: `translate(${b.x}px, ${b.y}px)`, width: b.width, height: b.height }} />;
  });
}
