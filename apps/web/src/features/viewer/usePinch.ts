import { type RefObject, useEffect, useRef } from 'react';

/** Two fingers on a touch screen, or Ctrl with the wheel (which is also what a trackpad pinch sends). */
export function usePinch(area: RefObject<HTMLElement | null>, onZoom: (by: number, at: [x: number, y: number]) => void) {
  const latest = useRef(onZoom);
  latest.current = onZoom;
  useEffect(() => {
    const el = area.current;
    if (!el) return;
    let last = 0;
    const spread = (t: TouchList) => Math.hypot(t[0]!.clientX - t[1]!.clientX, t[0]!.clientY - t[1]!.clientY);
    const onStart = (e: TouchEvent) => {
      last = e.touches.length === 2 ? spread(e.touches) : 0;
    };
    const onMove = (e: TouchEvent) => {
      if (e.touches.length !== 2 || !last) return;
      e.preventDefault();
      const now = spread(e.touches);
      const by = now / last;
      if (Math.abs(by - 1) < 0.02) return;
      last = now;
      latest.current(by, [(e.touches[0]!.clientX + e.touches[1]!.clientX) / 2, (e.touches[0]!.clientY + e.touches[1]!.clientY) / 2]);
    };
    const onEnd = () => (last = 0);
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const pixels = e.deltaMode ? e.deltaY * 20 : e.deltaY;
      latest.current(Math.exp(-Math.max(-60, Math.min(60, pixels)) / 200), [e.clientX, e.clientY]);
    };
    // Safari zooms the whole page unless its own gesture is stopped.
    const stop = (e: Event) => e.preventDefault();
    el.addEventListener('touchstart', onStart, { passive: true });
    el.addEventListener('touchmove', onMove, { passive: false });
    el.addEventListener('touchend', onEnd);
    el.addEventListener('wheel', onWheel, { passive: false });
    el.addEventListener('gesturestart', stop);
    return () => {
      el.removeEventListener('touchstart', onStart);
      el.removeEventListener('touchmove', onMove);
      el.removeEventListener('touchend', onEnd);
      el.removeEventListener('wheel', onWheel);
      el.removeEventListener('gesturestart', stop);
    };
  }, [area]);
}
