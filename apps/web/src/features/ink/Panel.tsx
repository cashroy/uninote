import { cx, IconAdd, IconButton, IconClose } from '@uninote/ui';
import { type ReactNode, useEffect, useRef } from 'react';
import styles from './ink.module.css';
import type { BarSide } from './prefs';

/** A small box of choices beside the toolbar. Writing goes on underneath, and closes it. */
export function Panel({ title, side, onClose, children }: { title: string; side: BarSide; onClose: () => void; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const from = document.activeElement as HTMLElement | null;
    box.current?.focus({ preventScroll: true });
    const outside = (e: PointerEvent) => {
      const at = e.target as Element;
      if (!box.current?.contains(at) && !at.closest?.('[data-panel-button]')) close.current();
    };
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || document.querySelector('dialog[open], [role=menu]')) return;
      e.preventDefault();
      e.stopPropagation();
      close.current();
      from?.focus();
    };
    addEventListener('pointerdown', outside, true);
    addEventListener('keydown', key, true);
    return () => {
      removeEventListener('pointerdown', outside, true);
      removeEventListener('keydown', key, true);
    };
  }, []);
  return (
    <div ref={box} role="dialog" aria-label={title} tabIndex={-1} className={cx(styles.panel, styles[`from-${side}`])}>
      <div className={styles.panelHead}><h2>{title}</h2><IconButton icon={IconClose} label="Close" onClick={onClose} /></div>
      {children}
    </div>
  );
}

/** Colours to pick from, and any other colour. */
export function Swatches({ label, colours, value, onChange, custom = true }: {
  label: string; colours: [string, string][]; value: string | null; onChange: (colour: string) => void; custom?: boolean;
}) {
  const own = value !== null && !colours.some(([, c]) => c === value);
  return (
    <div role="group" aria-label={label} className={styles.swatches}>
      {colours.map(([name, c]) => (
        <button key={c} type="button" aria-label={name} aria-pressed={c === value} onClick={() => onChange(c)}><span style={{ background: c }} /></button>
      ))}
      {custom && (
        <label data-on={own || undefined}>
          <span style={own ? { background: value } : undefined}>{!own && <IconAdd />}</span>
          <input type="color" aria-label="Own colour" value={value ?? '#0b0b0b'} onChange={(e) => onChange(e.target.value)} />
        </label>
      )}
    </div>
  );
}

export function Slider({ label, value, min, max, step, unit = '', onChange }: {
  label: string; value: number; min: number; max: number; step: number; unit?: string; onChange: (v: number) => void;
}) {
  return (
    <label className={styles.slider}>
      <span>{label}</span><output>{value}{unit}</output>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} />
    </label>
  );
}
