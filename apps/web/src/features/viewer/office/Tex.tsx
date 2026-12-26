import { useEffect, useRef } from 'react';
import { drawMath } from '../../notes/views';

export function Tex({ tex, block }: { tex: string; block?: boolean }) {
  const place = useRef<HTMLSpanElement>(null);
  useEffect(() => void drawMath(place.current!, tex, !!block), [tex, block]);
  return <span ref={place} data-tex>{tex}</span>;
}
