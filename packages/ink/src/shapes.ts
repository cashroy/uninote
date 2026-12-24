import { distanceToSegment, samplesBox } from './geometry';
import { type Point, type Samples, type Shape, STRIDE, UPRIGHT } from './types';

export const toSamples = (points: readonly Point[]): Samples => {
  const out = new Float32Array(points.length * STRIDE);
  points.forEach((p, i) => out.set([p.x, p.y, 0.5, UPRIGHT, 0, 0], i * STRIDE));
  return out;
};
export interface Clean {
  shape: Exclude<Shape, 'free'>;
  points: Samples;
}

const gap = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

/** Evenly spaced points along what was drawn. */
export function resample(points: Samples, count: number): Point[] {
  const all: Point[] = [];
  for (let i = 0; i < points.length; i += STRIDE) all.push({ x: points[i]!, y: points[i + 1]! });
  let total = 0;
  for (let i = 1; i < all.length; i++) total += gap(all[i]!, all[i - 1]!);
  const step = total / (count - 1);
  if (!step) return [all[0]!];
  const out = [all[0]!];
  let left = step;
  for (let i = 1; i < all.length; i++) {
    const [a, b] = [all[i - 1]!, all[i]!];
    const l = gap(a, b);
    let done = 0;
    while (l - done >= left && out.length < count) {
      done += left;
      out.push({ x: a.x + ((b.x - a.x) * done) / l, y: a.y + ((b.y - a.y) * done) / l });
      left = step;
    }
    left -= l - done;
  }
  if (out.length < count) out.push(all.at(-1)!);
  return out;
}

/** The corners left after dropping every point within `tolerance` of the line through its neighbours. */
function corners(points: Point[], tolerance: number): number[] {
  const keep = new Set([0, points.length - 1]);
  const split = (a: number, b: number) => {
    let [worst, at] = [tolerance, -1];
    for (let i = a + 1; i < b; i++) {
      const d = distanceToSegment(points[i]!.x, points[i]!.y, points[a]!.x, points[a]!.y, points[b]!.x, points[b]!.y);
      if (d > worst) [worst, at] = [d, i];
    }
    if (at < 0) return;
    keep.add(at);
    split(a, at);
    split(at, b);
  };
  split(0, points.length - 1);
  return [...keep].sort((a, b) => a - b);
}

const SNAP = (7 * Math.PI) / 180;
/** Nearly level or upright lines become exactly so. */
function straighten(a: Point, b: Point): Point {
  const angle = Math.atan2(b.y - a.y, b.x - a.x);
  const near = Math.round(angle / (Math.PI / 2)) * (Math.PI / 2);
  if (Math.abs(angle - near) > SNAP) return b;
  const l = gap(a, b);
  return { x: a.x + l * Math.cos(near), y: a.y + l * Math.sin(near) };
}

/**
 * The clean shape someone meant when they drew and held. Undefined when it is not one we know, and
 * then the drawing is left alone: a wrong guess is worse than none.
 */
export function recognise(points: Samples): Clean | undefined {
  const box = samplesBox(points);
  const size = Math.hypot(box.width, box.height);
  if (size < 12 || points.length < 4 * STRIDE) return undefined;
  const p = resample(points, 64);
  const [first, last] = [p[0]!, p.at(-1)!];
  let length = 0;
  for (let i = 1; i < p.length; i++) length += gap(p[i]!, p[i - 1]!);

  if (gap(first, last) > 0.92 * length) return { shape: 'line', points: toSamples([first, straighten(first, last)]) };
  const arrow = asArrow(p, size);
  if (arrow) return arrow;
  if (gap(first, last) > 0.28 * size) return undefined;

  const loop = [...p, first];
  let turns = corners(loop, size * 0.075).slice(0, -1).map((i) => loop[i]!);
  // Where the pencil started is only a corner if the line bends there.
  if (turns.length > 3 && distanceToSegment(turns[0]!.x, turns[0]!.y, turns.at(-1)!.x, turns.at(-1)!.y, turns[1]!.x, turns[1]!.y) < size * 0.08) turns.shift();
  turns = turns.filter((t, i) => gap(t, turns[(i + 1) % turns.length]!) > size * 0.12);
  const miss = (corner: Point[]) =>
    p.reduce((sum, q) => sum + Math.min(...corner.map((a, i) => {
      const b = corner[(i + 1) % corner.length]!;
      return distanceToSegment(q.x, q.y, a.x, a.y, b.x, b.y);
    })), 0) / p.length / size;

  const round = asEllipse(p);
  if (turns.length === 3 && miss(turns) < Math.min(0.035, round.miss * 1.1)) return { shape: 'polygon', points: toSamples(turns) };
  if (turns.length === 4) {
    const square = asBox(turns);
    if (miss(square ?? turns) < Math.min(0.045, round.miss * 1.15)) return { shape: 'polygon', points: toSamples(square ?? turns) };
  }
  return round.miss < 0.045 ? { shape: 'ellipse', points: round.points } : undefined;
}

function asBox(c: Point[]): Point[] | undefined {
  const xs = c.map((p) => p.x);
  const ys = c.map((p) => p.y);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const box = [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }];
  const size = Math.hypot(x1 - x0, y1 - y0);
  return c.every((p) => Math.min(...box.map((b) => gap(b, p))) < size * 0.13) ? box : undefined;
}

/** The ellipse with the same spread as the points, and how far they stray from it on average. */
function asEllipse(p: Point[]): { points: Samples; miss: number } {
  const xs = p.map((q) => q.x);
  const ys = p.map((q) => q.y);
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
  const cy = (Math.min(...ys) + Math.max(...ys)) / 2;
  let [xx, xy, yy] = [0, 0, 0];
  for (const q of p) {
    xx += (q.x - cx) ** 2;
    xy += (q.x - cx) * (q.y - cy);
    yy += (q.y - cy) ** 2;
  }
  let turn = Math.atan2(2 * xy, xx - yy) / 2;
  const reach = (angle: number) => {
    const all = p.map((q) => Math.abs((q.x - cx) * Math.cos(angle) + (q.y - cy) * Math.sin(angle)));
    return Math.max(...all) * 0.98;
  };
  let [a, b] = [reach(turn), reach(turn + Math.PI / 2)];
  const flat = Math.abs(turn - Math.round(turn / (Math.PI / 2)) * (Math.PI / 2)) < 0.2;
  if (flat || Math.abs(a - b) < 0.15 * Math.max(a, b)) {
    turn = 0;
    [a, b] = [reach(0), reach(Math.PI / 2)];
  }
  // Nearly round means round.
  if (Math.abs(a - b) < 0.13 * Math.max(a, b)) a = b = (a + b) / 2;
  const [c, s] = [Math.cos(turn), Math.sin(turn)];
  const miss = p.reduce((sum, q) => {
    const u = ((q.x - cx) * c + (q.y - cy) * s) / (a || 1);
    const v = (-(q.x - cx) * s + (q.y - cy) * c) / (b || 1);
    return sum + Math.abs(Math.hypot(u, v) - 1) * Math.min(a, b);
  }, 0) / p.length / (2 * Math.hypot(a, b) || 1);
  return { points: toSamples([{ x: cx, y: cy }, { x: cx + a * c, y: cy + a * s }, { x: cx - b * s, y: cy + b * c }]), miss };
}

/** A shaft and a head in one go: a long straight part, then a short zigzag at its end. */
function asArrow(p: Point[], size: number): Clean | undefined {
  const c = corners(p, size * 0.05).map((i) => p[i]!);
  if (c.length < 4 || c.length > 6) return undefined;
  const [tail, tip, ...head] = c as [Point, Point, ...Point[]];
  const shaft = gap(tail, tip);
  if (shaft < size * 0.75 || head.some((h) => gap(h, tip) > shaft * 0.5)) return undefined;
  // Both barbs point back along the shaft, one on each side of it.
  const sides = head.map((h) => ({ back: (tip.x - h.x) * (tip.x - tail.x) + (tip.y - h.y) * (tip.y - tail.y), side: (tip.x - tail.x) * (h.y - tip.y) - (tip.y - tail.y) * (h.x - tip.x) }));
  const barbs = sides.filter((s) => s.back > shaft * size * 0.03);
  if (!barbs.some((s) => s.side > 0) || !barbs.some((s) => s.side < 0)) return undefined;
  return { shape: 'arrow', points: toSamples([tail, straighten(tail, tip)]) };
}

/** Whether a stroke is a scribble back and forth over something, meant to rub it out. */
export function isScratch(points: Samples): boolean {
  if (points.length < 12 * STRIDE) return false;
  const box = samplesBox(points);
  const p = resample(points, 80);
  let length = 0;
  for (let i = 1; i < p.length; i++) length += gap(p[i]!, p[i - 1]!);
  const size = Math.hypot(box.width, box.height);
  if (size < 10 || length < 3.5 * size) return false;
  // Along the direction it mostly goes in, count the runs. A letter m has five.
  let [xx, xy, yy] = [0, 0, 0];
  for (let i = 1; i < p.length; i++) {
    const [dx, dy] = [p[i]!.x - p[i - 1]!.x, p[i]!.y - p[i - 1]!.y];
    [xx, xy, yy] = [xx + dx * dx, xy + dx * dy, yy + dy * dy];
  }
  const turn = Math.atan2(2 * xy, xx - yy) / 2;
  const main = (xx + yy + Math.hypot(xx - yy, 2 * xy)) / 2 / (xx + yy);
  let [reversals, top, bottom, way] = [0, -Infinity, Infinity, 0];
  for (const q of p) {
    const v = q.x * Math.cos(turn) + q.y * Math.sin(turn);
    top = Math.max(top, v);
    bottom = Math.min(bottom, v);
    if (way >= 0 && top - v > size * 0.3) {
      reversals++;
      [way, bottom] = [-1, v];
    } else if (way <= 0 && v - bottom > size * 0.3) {
      reversals++;
      [way, top] = [1, v];
    }
  }
  return reversals >= 6 && main > 0.72;
}

/** Draws the end of a held shape to where the pencil went next. */
export function follow(clean: Clean, from: Point, to: Point): Clean {
  const points = clean.points.slice();
  if (clean.shape === 'line' || clean.shape === 'arrow') {
    const n = points.length - STRIDE;
    const end = straighten({ x: points[0]!, y: points[1]! }, to);
    points[n] = end.x;
    points[n + 1] = end.y;
    return { ...clean, points };
  }
  const b = samplesBox(clean.points);
  const c = clean.shape === 'ellipse' ? { x: points[0]!, y: points[1]! } : { x: b.x + b.width / 2, y: b.y + b.height / 2 };
  const scale = Math.min(20, Math.max(0.05, gap(to, c) / Math.max(4, gap(from, c))));
  for (let i = 0; i < points.length; i += STRIDE) {
    points[i] = c.x + (points[i]! - c.x) * scale;
    points[i + 1] = c.y + (points[i + 1]! - c.y) * scale;
  }
  return { ...clean, points };
}
