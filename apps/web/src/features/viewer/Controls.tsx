import { cx, IconAdd, IconButton, IconClose, IconDown, IconLess, IconSearch, IconUp } from '@uninote/ui';
import { useEffect, useRef, useState } from 'react';
import type { Controls } from './types';
import styles from './viewer.module.css';

const NAMES = { page: 'Page', slide: 'Slide', sheet: 'Sheet', part: 'Part', time: 'Part' };

/** Page and size, floating over the document. */
export function PageControls({ controls, page, percent }: { controls: Controls; page: number; percent: number }) {
  const [typed, setTyped] = useState<string | null>(null);
  const { goTo, zoom, total, unit } = controls;
  const paged = goTo && total > 1 && unit !== 'part';
  if (!paged && !zoom) return null;
  const name = NAMES[unit];
  const go = () => {
    const n = Number(typed);
    if (typed && Number.isInteger(n) && n > 0) goTo?.(Math.min(total, n));
    setTyped(null);
  };
  return (
    <div className={styles.pages} role="group" aria-label="View">
      {paged && (
        <>
          <IconButton icon={IconUp} label={`Previous ${name.toLowerCase()}`} disabled={page <= 1} onClick={() => goTo(page - 1)} />
          <label>
            <input
              aria-label={`${name}, of ${total}`} inputMode="numeric" value={typed ?? page} onFocus={(e) => e.target.select()} onBlur={go}
              onChange={(e) => setTyped(e.target.value.replace(/\D/g, ''))} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
            />
            <span>of {total}</span>
          </label>
          <IconButton icon={IconDown} label={`Next ${name.toLowerCase()}`} disabled={page >= total} onClick={() => goTo(page + 1)} />
        </>
      )}
      {paged && zoom && <i />}
      {zoom && (
        <>
          <IconButton icon={IconLess} label="Smaller" keys="mod+-" onClick={() => zoom(1 / 1.2)} />
          <button type="button" className={styles.percent} aria-label={`Size ${percent}%. Go back to fitted`} onClick={() => zoom()}>{percent}%</button>
          <IconButton icon={IconAdd} label="Larger" keys="mod+=" onClick={() => zoom(1.2)} />
        </>
      )}
    </div>
  );
}

/** Find in this document. Enter and Shift+Enter move between matches. */
export function FindBar({ controls, found, noText, onClose }: { controls: Controls; found: { at: number; count: number }; noText: boolean; onClose: () => void }) {
  const [query, setQuery] = useState('');
  const box = useRef<HTMLInputElement>(null);
  useEffect(() => {
    box.current?.focus();
    return () => controls.endFind?.();
  }, [controls]);
  useEffect(() => {
    const timer = setTimeout(() => controls.find?.(query, 0), 150);
    return () => clearTimeout(timer);
  }, [controls, query]);
  return (
    <search className={cx(styles.find)}>
      <label>
        <IconSearch />
        <input
          ref={box} aria-label="Find in this document" placeholder="Find" value={query} enterKeyHint="search" autoComplete="off" autoCapitalize="off" spellCheck={false}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && query) controls.find?.(query, e.shiftKey ? -1 : 1);
          }}
        />
        <span role="status">{noText ? 'Scanned, no words' : !query ? '' : found.count ? `${found.at} of ${found.count}` : 'Not found'}</span>
      </label>
      <IconButton icon={IconUp} label="Previous match" disabled={!found.count} onClick={() => controls.find?.(query, -1)} />
      <IconButton icon={IconDown} label="Next match" disabled={!found.count} onClick={() => controls.find?.(query, 1)} />
      <IconButton icon={IconClose} label="Stop finding" onClick={onClose} />
    </search>
  );
}
