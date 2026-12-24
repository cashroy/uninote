import {
  cloneElement, type FocusEvent, type PointerEvent, type ReactElement, type Ref, useCallback, useEffect, useId, useLayoutEffect, useRef, useState,
} from 'react';
import { Kbd } from './small';
import { usePlacement } from './place';

interface Target {
  ref?: Ref<HTMLElement>;
  'aria-describedby'?: string;
}

/**
 * A short label on hover or keyboard focus. It never shows on touch, so nothing may be explained
 * only here. The child must be one element that passes on its `ref`.
 */
export function Tooltip({ text, keys, labelled = false, children }: {
  text: string;
  keys?: string | undefined;
  /** The child already says this in its own label, so screen readers can skip it. */
  labelled?: boolean;
  children: ReactElement<Target>;
}) {
  const id = useId();
  const anchor = useRef<HTMLElement>(null);
  const tip = useRef<HTMLDivElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const [open, setOpen] = useState(false);

  useLayoutEffect(() => {
    if (open) tip.current?.showPopover?.();
  }, [open]);
  usePlacement(open, anchor, tip, { align: 'center' });
  useEffect(() => () => clearTimeout(timer.current), []);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [open]);

  // Something further out, such as a Menu, may need the same element.
  const outer = children.props.ref;
  const setRef = useCallback(
    (el: HTMLElement | null) => {
      anchor.current = el;
      if (typeof outer === 'function') return outer(el);
      if (outer) outer.current = el;
    },
    [outer],
  );

  const hide = () => {
    clearTimeout(timer.current);
    setOpen(false);
  };
  return (
    <span
      style={{ display: 'contents' }}
      onPointerEnter={(e: PointerEvent) => {
        if (e.pointerType !== 'mouse') return;
        clearTimeout(timer.current);
        timer.current = setTimeout(() => setOpen(true), 500);
      }}
      onPointerLeave={hide}
      onPointerDown={hide}
      onFocus={(e: FocusEvent<HTMLElement>) => e.target.matches(':focus-visible') && setOpen(true)}
      onBlur={hide}
    >
      {cloneElement(children, { ref: setRef, ...(open && !labelled ? { 'aria-describedby': id } : {}) })}
      {open && (
        <div ref={tip} id={id} role="tooltip" popover="manual" aria-hidden={labelled || undefined} className="u-tooltip">
          {text} {keys && <Kbd keys={keys} />}
        </div>
      )}
    </span>
  );
}
