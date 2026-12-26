import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { type PageOverlayProps, useShownPages } from '../apps/web/src/features/viewer/overlay';

/** The smallest overlay there can be, to prove the slot: a box in the same place on every page, and a dot where it is pressed. */
export default function TestOverlay({ pages }: PageOverlayProps) {
  const shown = useShownPages(pages);
  const [dots, setDots] = useState<{ page: number; x: number; y: number }[]>([]);
  const [log, setLog] = useState<string[]>([]);
  useEffect(() => {
    const note = (what: string) => (p: { number: number }) => setLog((all) => [...all, `${what} ${p.number}`]);
    return pages.watch({ shown: note('shown'), hidden: note('hidden'), zoomed: note('zoomed') });
  }, [pages]);
  return (
    <>
      <output data-testid="overlay-log" hidden>{log.join(', ')}</output>
      {shown.map((page) =>
        createPortal(
          <svg viewBox={`0 0 ${page.size.width} ${page.size.height}`} width="100%" height="100%" data-size={`${Math.round(page.size.width)}x${Math.round(page.size.height)}`}>
            <rect
              x="100" y="200" width="200" height="100" fill="rgb(74 120 181 / 0.4)" style={{ pointerEvents: 'auto' }} data-testid={`box-${page.number}`}
              onPointerDown={(e) => setDots((all) => [...all, { page: page.number, x: (e.clientX - page.offset.x) / page.scale, y: (e.clientY - page.offset.y) / page.scale }])}
            />
            {dots.filter((d) => d.page === page.number).map((d, i) => <circle key={i} cx={d.x} cy={d.y} r="6" data-testid="dot" />)}
          </svg>,
          page.element, page.number,
        ),
      )}
    </>
  );
}
