import { type Element, type Point, type Rect, type Samples, STRIDE } from './types';

export const overlaps = (a: Rect, b: Rect) => a.x <= b.x + b.width && b.x <= a.x + a.width && a.y <= b.y + b.height && b.y <= a.y + a.height;
export const inside = (r: Rect, x: number, y: number) => x >= r.x && y >= r.y && x <= r.x + r.width && y <= r.y + r.height;
export const grow = (r: Rect, by: number): Rect => ({ x: r.x - by, y: r.y - by, width: r.width + 2 * by, height: r.height + 2 * by });
export function union(a: Rect | null, b: Rect | null): Rect | null {
  if (!a || !b) return a ?? b;
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return { x, y, width: Math.max(a.x + a.width, b.x + b.width) - x, height: Math.max(a.y + a.height, b.y + b.height) - y };
}
export const unionAll = (list: readonly (Rect | null)[]) => list.reduce<Rect | null>(union, null);

export function samplesBox(points: Samples): Rect {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (let i = 0; i < points.length; i += STRIDE) {
    x0 = Math.min(x0, points[i]!);
    y0 = Math.min(y0, points[i + 1]!);
    x1 = Math.max(x1, points[i]!);
    y1 = Math.max(y1, points[i + 1]!);
  }
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
}

/** Half extents of an ellipse given by its centre and the ends of its two axes. */
export function ellipse(points: Samples) {
  const [cx, cy] = [points[0]!, points[1]!];
  const a = { x: points[STRIDE]! - cx, y: points[STRIDE + 1]! - cy };
  const b = { x: points[2 * STRIDE]! - cx, y: points[2 * STRIDE + 1]! - cy };
  return { cx, cy, a, b };
}
export function ellipseOutline(points: Samples, count = 48): Point[] {
  const { cx, cy, a, b } = ellipse(points);
  return Array.from({ length: count }, (_, i) => {
    const t = (i / count) * 2 * Math.PI;
    return { x: cx + a.x * Math.cos(t) + b.x * Math.sin(t), y: cy + a.y * Math.cos(t) + b.y * Math.sin(t) };
  });
}

/** Lines a text box takes. Measured without a canvas, so every device agrees well enough on its box. */
export const LINE_HEIGHT = 1.35;
export function textLines(text: string, width: number, size: number, measure: (s: string) => number = (s) => s.length * size * 0.52): string[] {
  const out: string[] = [];
  for (const paragraph of text.split('\n')) {
    let line = '';
    for (const word of paragraph.split(/(?<=\s)/)) {
      if (line && measure((line + word).trimEnd()) > width) {
        out.push(line.trimEnd());
        line = '';
      }
      let rest = word;
      while (rest.length > 1 && measure(rest.trimEnd()) > width) {
        let n = rest.length - 1;
        while (n > 1 && measure(rest.slice(0, n)) > width) n--;
        out.push(rest.slice(0, n));
        rest = rest.slice(n);
      }
      line += rest;
    }
    out.push(line.trimEnd());
  }
  return out;
}

export const LINK_HEIGHT = 34;

/** Everything the element could touch when drawn. */
export function bounds(e: Element): Rect {
  switch (e.kind) {
    case 'stroke': {
      const pad = e.style.width * (e.shape === 'arrow' ? 5 : e.style.tool === 'pencil' ? 3 : 1.2) + 1;
      if (e.shape !== 'ellipse') return grow(samplesBox(e.points), pad);
      const { cx, cy, a, b } = ellipse(e.points);
      const [w, h] = [Math.hypot(a.x, b.x), Math.hypot(a.y, b.y)];
      return grow({ x: cx - w, y: cy - h, width: 2 * w, height: 2 * h }, pad);
    }
    case 'tape':
      return grow({ x: Math.min(e.x1, e.x2), y: Math.min(e.y1, e.y2), width: Math.abs(e.x2 - e.x1), height: Math.abs(e.y2 - e.y1) }, e.width / 2 + 1);
    case 'text':
      // Generous, because the real font may wrap to one line more.
      return grow({ x: e.x, y: e.y, width: e.width, height: (textLines(e.text, e.width, e.size).length + 1) * e.size * LINE_HEIGHT }, 4);
    case 'image':
      return { x: e.x, y: e.y, width: e.width, height: e.height };
    case 'link':
      return { x: e.x, y: e.y, width: e.width, height: LINK_HEIGHT };
  }
}

export function distanceToSegment(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const l = dx * dx + dy * dy;
  const t = l ? Math.min(1, Math.max(0, ((px - ax) * dx + (py - ay) * dy) / l)) : 0;
  return Math.hypot(px - ax - t * dx, py - ay - t * dy);
}
const side = (ax: number, ay: number, bx: number, by: number, cx: number, cy: number) => Math.sign((bx - ax) * (cy - ay) - (by - ay) * (cx - ax));
export function segmentDistance(a: Point, b: Point, c: Point, d: Point): number {
  if (side(a.x, a.y, b.x, b.y, c.x, c.y) !== side(a.x, a.y, b.x, b.y, d.x, d.y) && side(c.x, c.y, d.x, d.y, a.x, a.y) !== side(c.x, c.y, d.x, d.y, b.x, b.y)) return 0;
  return Math.min(
    distanceToSegment(a.x, a.y, c.x, c.y, d.x, d.y), distanceToSegment(b.x, b.y, c.x, c.y, d.x, d.y),
    distanceToSegment(c.x, c.y, a.x, a.y, b.x, b.y), distanceToSegment(d.x, d.y, a.x, a.y, b.x, b.y),
  );
}
export function inPolygon(x: number, y: number, polygon: readonly Point[]): boolean {
  let odd = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [a, b] = [polygon[i]!, polygon[j]!];
    if (a.y > y !== b.y > y && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) odd = !odd;
  }
  return odd;
}

/** The middle line of a stroke, as points. */
export function spine(e: Extract<Element, { kind: 'stroke' }>): Point[] {
  if (e.shape === 'ellipse') {
    const round = ellipseOutline(e.points);
    return [...round, round[0]!];
  }
  const out: Point[] = [];
  for (let i = 0; i < e.points.length; i += STRIDE) out.push({ x: e.points[i]!, y: e.points[i + 1]! });
  if (e.shape === 'polygon') out.push(out[0]!);
  return out;
}

/** Whether something dragged from `a` to `b`, `radius` wide, touches the element. */
export function touches(e: Element, a: Point, b: Point, radius: number): boolean {
  if (e.kind === 'stroke') {
    const reach = radius + e.style.width / 2;
    const line = spine(e);
    if (line.length === 1) return distanceToSegment(line[0]!.x, line[0]!.y, a.x, a.y, b.x, b.y) <= reach;
    for (let i = 1; i < line.length; i++) if (segmentDistance(a, b, line[i - 1]!, line[i]!) <= reach) return true;
    return false;
  }
  if (e.kind === 'tape') return segmentDistance(a, b, { x: e.x1, y: e.y1 }, { x: e.x2, y: e.y2 }) <= radius + e.width / 2;
  return overlaps(grow(bounds(e), -2), grow({ x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width: Math.abs(a.x - b.x), height: Math.abs(a.y - b.y) }, radius));
}

/** Whether most of the element lies inside a loop drawn around it. */
export function enclosed(e: Element, loop: readonly Point[]): boolean {
  let points: Point[];
  if (e.kind === 'stroke') points = spine(e);
  else if (e.kind === 'tape') points = [{ x: e.x1, y: e.y1 }, { x: (e.x1 + e.x2) / 2, y: (e.y1 + e.y2) / 2 }, { x: e.x2, y: e.y2 }];
  else {
    const b = e.kind === 'text' ? { ...bounds(e), height: textLines(e.text, e.width, e.size).length * e.size * LINE_HEIGHT } : bounds(e);
    points = [0.15, 0.5, 0.85].flatMap((u) => [0.15, 0.5, 0.85].map((v) => ({ x: b.x + b.width * u, y: b.y + b.height * v })));
  }
  return points.filter((p) => inPolygon(p.x, p.y, loop)).length > points.length * 0.6;
}

/** Move and resize: scaled about (`fromX`, `fromY`), then shifted. */
export interface Change {
  dx: number;
  dy: number;
  scale: number;
  fromX: number;
  fromY: number;
}
export function transformed<E extends Element>(e: E, c: Change): E {
  const X = (x: number) => (x - c.fromX) * c.scale + c.fromX + c.dx;
  const Y = (y: number) => (y - c.fromY) * c.scale + c.fromY + c.dy;
  const out: Element = { ...e };
  switch (out.kind) {
    case 'stroke': {
      const points = out.points.slice();
      for (let i = 0; i < points.length; i += STRIDE) {
        points[i] = X(points[i]!);
        points[i + 1] = Y(points[i + 1]!);
      }
      out.points = points;
      out.style = { ...out.style, width: Math.round(out.style.width * c.scale * 20) / 20 || 0.05 };
      break;
    }
    case 'tape':
      Object.assign(out, { x1: X(out.x1), y1: Y(out.y1), x2: X(out.x2), y2: Y(out.y2), width: out.width * c.scale });
      break;
    case 'text':
      Object.assign(out, { x: X(out.x), y: Y(out.y), width: out.width * c.scale, size: out.size * c.scale });
      break;
    case 'image':
      Object.assign(out, { x: X(out.x), y: Y(out.y), width: out.width * c.scale, height: out.height * c.scale });
      break;
    case 'link':
      Object.assign(out, { x: X(out.x), y: Y(out.y), width: Math.max(80, out.width * c.scale) });
  }
  return out as E;
}
