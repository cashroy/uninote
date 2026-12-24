import { useEffect, useRef } from 'react';

/** Keeps the page above the on-screen keyboard. An iPhone slides it underneath instead. */
export function useVisibleHeight() {
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const view = window.visualViewport;
    if (!view) return;
    const update = () => {
      const el = root.current;
      if (!el || view.scale > 1.01) return;
      const keyboard = innerHeight - view.height > 80;
      if (keyboard) el.style.setProperty('--visible-height', `${view.height}px`);
      else el.style.removeProperty('--visible-height');
      el.style.top = keyboard ? `${view.offsetTop}px` : '';
    };
    view.addEventListener('resize', update);
    view.addEventListener('scroll', update);
    return () => {
      view.removeEventListener('resize', update);
      view.removeEventListener('scroll', update);
    };
  }, []);
  return root;
}
