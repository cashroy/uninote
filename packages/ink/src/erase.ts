import type { PageDoc } from './doc';
import { distanceToSegment, grow, touches } from './geometry';
import { type Element, type ElementId, type NewElement, type Point, type Rect, type Samples, STRIDE } from './types';

export type EraseMode = 'stroke' | 'touch' | 'highlighter';
/** Pictures, text and links go only through the lasso, so rubbing out a word never takes a photo with it. */
const erasable = (e: Element, mode: EraseMode) =>
  mode === 'highlighter' ? e.kind === 'stroke' && e.style.tool === 'highlighter' : e.kind === 'stroke' || (e.kind === 'tape' && mode === 'stroke');

export function sweep(a: Point, b: Point, radius: number): Rect {
  return grow({ x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width: Math.abs(a.x - b.x), height: Math.abs(a.y - b.y) }, radius);
}

/** Rub out along a short move. `allowed` says which layers can change. Returns whether anything went. */
export function eraseAlong(doc: PageDoc, a: Point, b: Point, radius: number, mode: EraseMode, allowed: (e: Element) => boolean): boolean {
  const hit = doc.near(sweep(a, b, radius)).filter((e) => erasable(e, mode) && allowed(e) && touches(e, a, b, radius));
  if (!hit.length) return false;
  const pieces: NewElement[] = [];
  const gone: ElementId[] = [];
  for (const e of hit) {
    if (mode !== 'touch' || e.kind !== 'stroke' || e.shape === 'ellipse') {
      gone.push(e.id);
      continue;
    }
    const parts = cut(dense(e.points, e.shape === 'polygon', Math.max(0.5, radius / 3)), a, b, radius + e.style.width / 2);
    const { id, ...rest } = e;
    gone.push(id);
    for (const points of parts) {
      // A dot left behind by the edge of the eraser is not worth keeping.
      if (points.length > STRIDE) pieces.push({ ...rest, shape: e.shape === 'polygon' || e.shape === 'arrow' ? 'line' : e.shape, points });
    }
  }
  return doc.change(pieces, gone).length > 0 || gone.length > 0;
}

/** Extra samples on long gaps, so that a cut lands where the eraser was. */
function dense(points: Samples, closed: boolean, step: number): Samples {
  const n = points.length / STRIDE;
  const out: number[] = [];
  for (let i = 0; i < n - (closed ? 0 : 1); i++) {
    const [a, b] = [i * STRIDE, ((i + 1) % n) * STRIDE];
    const l = Math.hypot(points[b]! - points[a]!, points[b + 1]! - points[a + 1]!);
    const k = Math.min(400, Math.max(1, Math.ceil(l / step)));
    for (let j = 0; j < k; j++) for (let f = 0; f < STRIDE; f++) out.push(points[a + f]! + ((points[b + f]! - points[a + f]!) * j) / k);
  }
  out.push(...points.subarray(closed ? 0 : (n - 1) * STRIDE, closed ? STRIDE : n * STRIDE));
  return Float32Array.from(out);
}

function cut(points: Samples, a: Point, b: Point, reach: number): Samples[] {
  const out: Samples[] = [];
  let from = -1;
  const end = (to: number) => {
    if (from >= 0) {
      const part = points.slice(from, to);
      const t0 = part[5]!;
      for (let i = 5; i < part.length; i += STRIDE) part[i] = part[i]! - t0;
      out.push(part);
    }
    from = -1;
  };
  for (let i = 0; i < points.length; i += STRIDE) {
    if (distanceToSegment(points[i]!, points[i + 1]!, a.x, a.y, b.x, b.y) <= reach) end(i);
    else if (from < 0) from = i;
  }
  end(points.length);
  return out;
}
