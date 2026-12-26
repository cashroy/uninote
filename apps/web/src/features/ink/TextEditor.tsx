import type { InkPage } from '@uninote/core';
import { type Board, inkOn, PAPER, type TextBox, without } from '@uninote/ink';
import { useEffect, useRef, useState } from 'react';
import { useDocument } from './document';
import styles from './ink.module.css';
import { usePrefs } from './prefs';
import { type BoardStore, useFollow } from './store';

export interface Typing {
  page: InkPage;
  x: number;
  y: number;
  existing: TextBox | null;
}

/** Typing straight onto the page, at the size and place the text will have. */
export function TextEditor({ typing, layer, store, onDone }: { typing: Typing; layer: 0 | 1; store: BoardStore; onDone: () => void }) {
  const board = useFollow(store);
  const [prefs] = usePrefs();
  const doc = useDocument();
  const { page, existing } = typing;
  const [text, setText] = useState(existing?.text ?? '');
  const area = useRef<HTMLTextAreaElement>(null);
  const size = existing?.size ?? prefs.text.size;
  const colour = existing?.colour ?? prefs.text.colour;
  const x = existing?.x ?? Math.max(4, Math.min(typing.x, page.width - 60));
  const y = existing?.y ?? typing.y - size * 0.7;
  const width = existing?.width ?? Math.max(60, Math.min(280, page.width - x - 16));

  useEffect(() => area.current?.focus(), []);
  useEffect(() => {
    const el = area.current;
    if (!el) return;
    el.style.height = '0';
    el.style.height = `${el.scrollHeight}px`;
  }, [text, board?.scale]);

  const finished = useRef(false);
  const latest = useRef(() => undefined as void);
  latest.current = () => {
    if (finished.current || !store.board) return;
    save(store.board);
  };
  const save = (b: Board) => {
    const value = text.replace(/\s+$/, '');
    if (value === (existing?.text ?? '')) return;
    finished.current = true;
    const made = { kind: 'text' as const, layer: existing?.layer ?? layer, at: existing?.at ?? Date.now(), x, y, width, size, colour, text: value };
    b.change(page.id, value ? [existing ? { ...without(existing), text: value } as typeof made : made] : [], existing ? [existing.id] : []);
  };
  // Leaving the page in any way keeps what was typed.
  useEffect(() => () => latest.current(), []);

  const at = board?.toBoard(page.id, { x, y });
  if (!board || !at) return null;
  return (
    <textarea
      ref={area} className={styles.typing} aria-label="Text on the page" value={text} onChange={(e) => setText(e.target.value)} spellCheck
      onBlur={() => {
        latest.current();
        onDone();
      }}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Escape') {
          e.preventDefault();
          e.currentTarget.blur();
        }
      }}
      style={{
        left: at.x, top: at.y, width: width * board.scale + 2, fontSize: size * board.scale, color: inkOn(colour, page.colour === 'dark'),
        // What is printed there still shows through a little.
        background: doc?.under.has(page.id) ? 'rgb(255 255 255 / 0.82)' : PAPER[page.colour], rotate: `${page.turned}deg`,
      }}
    />
  );
}
