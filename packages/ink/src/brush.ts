import { ellipse, ellipseOutline } from './geometry';
import { type Colour, type Samples, STRIDE, type Stroke, type Style, type Tool, UPRIGHT } from './types';

/** The part of a canvas path that ink needs. PDF pages have one too. */
export interface Path {
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
  bezierCurveTo(ax: number, ay: number, bx: number, by: number, x: number, y: number): void;
  closePath(): void;
}

/** What to draw a stroke with: one filled outline, or one line of even width. */
export interface Look {
  how: 'fill' | 'stroke';
  width: number;
  alpha: number;
  flat?: boolean;
  /** Pencil texture, where the surface can do it. */
  grain?: boolean;
  build: (path: Path) => void;
}

export const ALPHA: Record<Tool, number> = { pen: 1, ballpoint: 1, fountain: 1, pencil: 0.78, highlighter: 0.38 };
/** Even-width tools can be stroked by the browser, which is quicker and exact. */
const even = (tool: Tool) => tool === 'ballpoint' || tool === 'highlighter';
const NIB = -Math.PI / 4;

/** How wide the ink is at one sample. `dir` is the way the pencil was moving. */
export function widthAt(style: Style, pressure: number, altitude: number, dir: number): number {
  const w = style.width;
  switch (style.tool) {
    case 'pen':
      return w * (0.5 + pressure);
    case 'fountain':
      return w * (0.4 + 1.1 * Math.abs(Math.sin(dir - NIB))) * (0.65 + 0.8 * pressure);
    case 'pencil': {
      // Leaning it over shades with the side of the lead.
      const lean = Math.min(1, Math.max(0, (UPRIGHT * 0.62 - altitude) / (UPRIGHT * 0.4)));
      return w * (0.7 + 0.5 * pressure + 4.5 * lean * lean);
    }
    default:
      return w;
  }
}

/**
 * Which way, and how fast, the curve leaves sample `i` and arrives at the next. Takes the uneven gaps
 * between samples into account (centripetal), so a sharp corner after a long line stays sharp instead
 * of swinging past it.
 */
function tangents(points: Samples, i: number): [ax: number, ay: number, bx: number, by: number] {
  const n = points.length / STRIDE;
  const at = (k: number, f: number) => points[Math.min(n - 1, Math.max(0, k)) * STRIDE + f]!;
  const gap = (a: number, b: number) => Math.sqrt(Math.hypot(at(a, 0) - at(b, 0), at(a, 1) - at(b, 1)));
  const [d1, d2, d3] = [gap(i, i - 1), gap(i + 1, i), gap(i + 2, i + 1)];
  const axis = (f: number): [number, number] => {
    const [p0, p1, p2, p3] = [at(i - 1, f), at(i, f), at(i + 1, f), at(i + 2, f)];
    const m1 = d1 ? p2 - p1 + d2 * ((p1 - p0) / d1 - (p2 - p0) / (d1 + d2)) : p2 - p1;
    const m2 = d3 ? p2 - p1 + d2 * ((p3 - p2) / d3 - (p3 - p1) / (d2 + d3)) : p2 - p1;
    return [m1, m2];
  };
  const [[ax, bx], [ay, by]] = [axis(0), axis(1)];
  return [ax, ay, bx, by];
}

/** The curve through the samples, close enough together to draw as straight pieces: x, y, half width. */
export function outline(points: Samples, style: Style): Float32Array {
  const n = points.length / STRIDE;
  const out: number[] = [];
  const at = (i: number, f: number) => points[Math.min(n - 1, Math.max(0, i)) * STRIDE + f]!;
  let last = NaN;
  const add = (x: number, y: number, p: number, a: number, dir: number) => {
    const w = widthAt(style, p, a, dir) / 2;
    // Width follows pressure with a little weight, or light shaking shows as beads.
    last = Number.isNaN(last) ? w : last + (w - last) * 0.45;
    out.push(x, y, last);
  };
  for (let i = 0; i < n - 1; i++) {
    const [x1, y1, x2, y2] = [at(i, 0), at(i, 1), at(i + 1, 0), at(i + 1, 1)];
    // Two readings in one place add nothing but a knob.
    if (x1 === x2 && y1 === y2) continue;
    const [ax, ay, bx, by] = tangents(points, i);
    const bend = Math.hypot(ax - x2 + x1, ay - y2 + y1) + Math.hypot(bx - x2 + x1, by - y2 + y1);
    const steps = Math.min(12, Math.max(1, Math.ceil(Math.sqrt(bend / 0.35))));
    const dir = Math.atan2(y2 - y1, x2 - x1);
    for (let k = 0; k < steps; k++) {
      const t = k / steps;
      const mix = (p: number, q: number, m: number, k: number) =>
        p + m * t + (3 * (q - p) - 2 * m - k) * t * t + (2 * (p - q) + m + k) * t * t * t;
      add(mix(x1, x2, ax, bx), mix(y1, y2, ay, by), at(i, 2) + (at(i + 1, 2) - at(i, 2)) * t, at(i, 3) + (at(i + 1, 3) - at(i, 3)) * t, dir);
    }
  }
  add(at(n - 1, 0), at(n - 1, 1), at(n - 1, 2), at(n - 1, 3), n > 1 ? Math.atan2(at(n - 1, 1) - at(n - 2, 1), at(n - 1, 0) - at(n - 2, 0)) : 0);
  return Float32Array.from(out);
}

const K = 0.5523;
export function dot(path: Path, x: number, y: number, r: number) {
  path.moveTo(x + r, y);
  path.bezierCurveTo(x + r, y + r * K, x + r * K, y + r, x, y + r);
  path.bezierCurveTo(x - r * K, y + r, x - r, y + r * K, x - r, y);
  path.bezierCurveTo(x - r, y - r * K, x - r * K, y - r, x, y - r);
  path.bezierCurveTo(x + r * K, y - r, x + r, y - r * K, x + r, y);
  path.closePath();
}

/**
 * The outline of a line that changes width. It is cut at sharp turns, and each piece gets round ends,
 * so that turning back on itself never leaves a gap.
 */
function ribbon(path: Path, c: Float32Array) {
  const n = c.length / 3;
  if (n === 1) return dot(path, c[0]!, c[1]!, c[2]!);
  let from = 0;
  const angle = (i: number) => Math.atan2(c[3 * i + 4]! - c[3 * i + 1]!, c[3 * i + 3]! - c[3 * i]!);
  const piece = (a: number, b: number) => {
    // Goes round the same way as `dot`, or the two would cancel out where they overlap.
    const right: [number, number][] = [];
    for (let i = a; i <= b; i++) {
      const [px, py] = [c[3 * Math.max(a, i - 1)]!, c[3 * Math.max(a, i - 1) + 1]!];
      const [qx, qy] = [c[3 * Math.min(b, i + 1)]!, c[3 * Math.min(b, i + 1) + 1]!];
      const l = Math.hypot(qx - px, qy - py) || 1;
      const [nx, ny, w] = [(qy - py) / l, -(qx - px) / l, c[3 * i + 2]!];
      const [x, y] = [c[3 * i]!, c[3 * i + 1]!];
      if (i === a) path.moveTo(x + nx * w, y + ny * w);
      else path.lineTo(x + nx * w, y + ny * w);
      right.push([x - nx * w, y - ny * w]);
    }
    for (const [x, y] of right.reverse()) path.lineTo(x, y);
    path.closePath();
    dot(path, c[3 * b]!, c[3 * b + 1]!, c[3 * b + 2]!);
  };
  dot(path, c[0]!, c[1]!, c[2]!);
  for (let i = 1; i < n - 1; i++) {
    const turn = Math.abs(((angle(i) - angle(i - 1) + 3 * Math.PI) % (2 * Math.PI)) - Math.PI);
    if (turn > 1) {
      piece(from, i);
      from = i;
    }
  }
  piece(from, n - 1);
}

function curve(path: Path, points: Samples) {
  const n = points.length / STRIDE;
  const at = (i: number, f: number) => points[Math.min(n - 1, Math.max(0, i)) * STRIDE + f]!;
  path.moveTo(at(0, 0), at(0, 1));
  if (n === 1) path.lineTo(at(0, 0) + 0.01, at(0, 1));
  for (let i = 0; i < n - 1; i++) {
    const [ax, ay, bx, by] = tangents(points, i);
    path.bezierCurveTo(at(i, 0) + ax / 3, at(i, 1) + ay / 3, at(i + 1, 0) - bx / 3, at(i + 1, 1) - by / 3, at(i + 1, 0), at(i + 1, 1));
  }
}

/** How to draw a stroke. Shapes have an even width whatever pen drew them. */
export function look(s: Pick<Stroke, 'shape' | 'style' | 'points'>): Look {
  const { style, shape, points } = s;
  const alpha = ALPHA[style.tool];
  const base = { alpha, width: style.width, flat: style.tool === 'highlighter' };
  if (shape === 'free') {
    if (even(style.tool)) return { ...base, how: 'stroke', build: (p) => curve(p, points) };
    return { ...base, how: 'fill', grain: style.tool === 'pencil', build: (p) => ribbon(p, outline(points, style)) };
  }
  if (shape === 'ellipse') {
    const { cx, cy, a, b } = ellipse(points);
    return {
      ...base, how: 'stroke',
      build: (p) => {
        const at = (u: number, v: number) => [cx + a.x * u + b.x * v, cy + a.y * u + b.y * v] as const;
        p.moveTo(...at(1, 0));
        p.bezierCurveTo(...at(1, K), ...at(K, 1), ...at(0, 1));
        p.bezierCurveTo(...at(-K, 1), ...at(-1, K), ...at(-1, 0));
        p.bezierCurveTo(...at(-1, -K), ...at(-K, -1), ...at(0, -1));
        p.bezierCurveTo(...at(K, -1), ...at(1, -K), ...at(1, 0));
        p.closePath();
      },
    };
  }
  return {
    ...base, how: 'stroke',
    build: (p) => {
      const n = points.length / STRIDE;
      const [x, y] = [(i: number) => points[i * STRIDE]!, (i: number) => points[i * STRIDE + 1]!];
      p.moveTo(x(0), y(0));
      for (let i = 1; i < n; i++) p.lineTo(x(i), y(i));
      if (shape === 'polygon') p.closePath();
      if (shape === 'arrow' && n > 1) {
        const dir = Math.atan2(y(n - 1) - y(n - 2), x(n - 1) - x(n - 2));
        const size = Math.min(6 + style.width * 3, Math.hypot(x(n - 1) - x(n - 2), y(n - 1) - y(n - 2)) * 0.6);
        p.moveTo(x(n - 1) - size * Math.cos(dir - 0.5), y(n - 1) - size * Math.sin(dir - 0.5));
        p.lineTo(x(n - 1), y(n - 1));
        p.lineTo(x(n - 1) - size * Math.cos(dir + 0.5), y(n - 1) - size * Math.sin(dir + 0.5));
      }
    },
  };
}

/** A gentle three-sample average over closely spaced samples: takes out shake, keeps corners and ends. */
export function smooth(points: Samples): Samples {
  const n = points.length / STRIDE;
  if (n < 5) return points;
  const out = points.slice();
  for (let i = 1; i < n - 1; i++) {
    const at = i * STRIDE;
    const [ax, ay] = [points[at]! - points[at - STRIDE]!, points[at + 1]! - points[at - STRIDE + 1]!];
    const [bx, by] = [points[at + STRIDE]! - points[at]!, points[at + STRIDE + 1]! - points[at + 1]!];
    const [la, lb] = [Math.hypot(ax, ay), Math.hypot(bx, by)];
    const corner = la > 0.4 && lb > 0.4 && ax * bx + ay * by < 0.3 * la * lb;
    for (const f of [0, 1, 2, 3]) {
      if (f < 2 && (corner || la > 4 || lb > 4)) continue;
      out[at + f] = (points[at - STRIDE + f]! + 2 * points[at + f]! + points[at + STRIDE + f]!) / 4;
    }
  }
  return out;
}

const light = (c: Colour) => {
  const n = parseInt(c.slice(1), 16);
  return (0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
};
/** Near-black ink shows as near-white on dark paper, and the other way round, so turning a page dark hides nothing. */
export function inkOn(colour: Colour, darkPaper: boolean): Colour {
  const l = light(colour);
  if (darkPaper && l < 0.2) return '#f2f2f2';
  if (!darkPaper && l > 0.92) return '#0b0b0b';
  return colour;
}

export { ellipseOutline };
