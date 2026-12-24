import {
  cloneElement, type KeyboardEvent, type MouseEvent, type ReactElement, type Ref, useEffect, useId, useLayoutEffect, useRef, useState,
} from 'react';
import type { Icon } from './icons';
import { type Align, usePlacement } from './place';
import { Kbd } from './small';

export type MenuItem =
  | { label: string; icon?: Icon; keys?: string; disabled?: boolean; onSelect: () => void }
  | 'line';

interface Trigger {
  ref?: Ref<HTMLElement>;
  onClick?: (e: MouseEvent) => void;
  'aria-haspopup'?: 'menu';
  'aria-expanded'?: boolean;
  'aria-controls'?: string;
}

/** A button that opens a list of actions. The child is the button, and must pass on its `ref`. */
export function Menu({ label, items, align = 'end', children }: {
  /** Names the menu for screen readers. */
  label: string;
  items: readonly MenuItem[];
  align?: Align;
  children: ReactElement<Trigger>;
}) {
  const id = useId();
  const trigger = useRef<HTMLElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const typed = useRef({ text: '', at: 0 });
  const [open, setOpen] = useState(false);
  const options = () => [...(menu.current?.querySelectorAll<HTMLElement>('[role=menuitem]') ?? [])];

  useLayoutEffect(() => {
    if (open) menu.current?.showPopover?.();
  }, [open]);
  usePlacement(open, trigger, menu, { align });
  useEffect(() => {
    if (!open) return;
    options()[0]?.focus();
    const outside = (e: PointerEvent) => {
      const at = e.target as Node;
      if (!menu.current?.contains(at) && !trigger.current?.contains(at)) setOpen(false);
    };
    addEventListener('pointerdown', outside, true);
    return () => removeEventListener('pointerdown', outside, true);
  }, [open]);

  const close = () => {
    trigger.current?.focus();
    setOpen(false);
  };
  const onKeyDown = (e: KeyboardEvent) => {
    const all = options();
    const at = all.indexOf(document.activeElement as HTMLElement);
    const to = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: all.length - 1 }[e.key];
    if (to !== undefined) {
      e.preventDefault();
      all[(to + all.length) % all.length]?.focus();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      close();
    } else if (e.key === 'Tab') {
      close();
    } else if (e.key.length === 1 && e.key !== ' ' && !e.ctrlKey && !e.metaKey) {
      const now = Date.now();
      typed.current = { text: (now - typed.current.at < 600 ? typed.current.text : '') + e.key.toLowerCase(), at: now };
      [...all.slice(at + 1), ...all].find((o) => o.textContent?.toLowerCase().startsWith(typed.current.text))?.focus();
    }
  };

  return (
    <>
      {cloneElement(children, {
        ref: trigger,
        onClick: () => setOpen((o) => !o),
        'aria-haspopup': 'menu',
        'aria-expanded': open,
        ...(open ? { 'aria-controls': id } : {}),
      })}
      {open && (
        // eslint-disable-next-line jsx-a11y/interactive-supports-focus -- focus sits on the items
        <div ref={menu} id={id} role="menu" aria-label={label} popover="manual" className="u-menu" onKeyDown={onKeyDown}>
          {items.map((item, i) =>
            item === 'line' ? (
              <div key={i} role="separator" className="u-menu__line" />
            ) : (
              <button
                key={item.label} type="button" role="menuitem" tabIndex={-1} aria-disabled={item.disabled || undefined} className="u-menu__item"
                onClick={() => {
                  if (item.disabled) return;
                  // Focus goes back first, so that a dialog opened by the action can take it from there.
                  close();
                  item.onSelect();
                }}
              >
                {item.icon && <item.icon />}
                <span>{item.label}</span>
                {item.keys && <Kbd keys={item.keys} />}
              </button>
            ),
          )}
        </div>
      )}
    </>
  );
}
