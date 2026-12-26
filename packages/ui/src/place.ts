import { type RefObject, useLayoutEffect } from 'react';

export type Side = 'top' | 'bottom';
export type Align = 'start' | 'center' | 'end';

const EDGE = 8;

/** Puts a top-layer element beside its anchor, flipping and shifting to stay on screen. */
export function usePlacement(
  open: boolean,
  anchor: RefObject<HTMLElement | null>,
  floating: RefObject<HTMLElement | null>,
  { side = 'bottom', align = 'start', gap = 6 }: { side?: Side; align?: Align; gap?: number } = {},
) {
  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const a = anchor.current?.getBoundingClientRect();
      const box = floating.current;
      if (!a || !box) return;
      const { offsetWidth: width, offsetHeight: height } = box;
      const below = a.bottom + gap;
      const above = a.top - gap - height;
      const fitsBelow = below + height <= innerHeight - EDGE;
      const fitsAbove = above >= EDGE;
      const top = side === 'bottom' ? (fitsBelow || !fitsAbove ? below : above) : fitsAbove || !fitsBelow ? above : below;
      const left = align === 'start' ? a.left : align === 'end' ? a.right - width : a.left + (a.width - width) / 2;
      box.style.top = `${Math.max(EDGE, Math.min(top, innerHeight - height - EDGE))}px`;
      box.style.left = `${Math.max(EDGE, Math.min(left, innerWidth - width - EDGE))}px`;
    };
    place();
    addEventListener('resize', place);
    addEventListener('scroll', place, true);
    return () => {
      removeEventListener('resize', place);
      removeEventListener('scroll', place, true);
    };
  }, [open, anchor, floating, side, align, gap]);
}
