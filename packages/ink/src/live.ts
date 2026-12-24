import { ALPHA, inkOn, look, widthAt } from './brush';
import { grow, samplesBox, union } from './geometry';
import { CanvasSurface, dropCanvas, makeCanvas } from './paint';
import { type Colour, type Point, type Rect, type Samples, STRIDE, type Style } from './types';

/** From page points to canvas pixels. */
export type Matrix = [a: number, b: number, c: number, d: number, e: number, f: number];
export const apply = (m: Matrix, p: Point): Point => ({ x: m[0] * p.x + m[2] * p.y + m[4], y: m[1] * p.x + m[3] * p.y + m[5] });
export function invert([a, b, c, d, e, f]: Matrix): Matrix {
  const k = 1 / (a * d - b * c);
  return [d * k, -b * k, -c * k, a * k, (c * f - d * e) * k, (b * e - a * f) * k];
}
export const scaleOf = (m: Matrix) => Math.hypot(m[0], m[1]);

/**
 * The ink under the pencil. Finished pieces go on one canvas and are never drawn again. The last bit,
 * which still changes, and any guess at where the pencil goes next, are on a second one above it.
 */
export class LiveInk {
  readonly dry: HTMLCanvasElement;
  readonly wet: HTMLCanvasElement;
  private readonly dryCtx: CanvasRenderingContext2D;
  private readonly wetCtx: CanvasRenderingContext2D;
  private matrix: Matrix = [1, 0, 0, 1, 0, 0];
  private style: Style = { tool: 'pen', colour: '#0b0b0b', width: 1.4 };
  private colour: Colour = '#0b0b0b';
  private last: number[][] = [];
  private dryBox: Rect | null = null;
  private wetBox: Rect | null = null;

  constructor(host: HTMLElement, width: number, height: number) {
    [this.dry, this.wet] = [makeCanvas(width, height), makeCanvas(width, height)];
    for (const c of [this.dry, this.wet]) {
      c.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none';
      c.setAttribute('aria-hidden', 'true');
      host.append(c);
    }
    // A hint that some browsers use to skip a step between drawing and the screen. Others ignore it.
    this.dryCtx = this.dry.getContext('2d', { desynchronized: true })!;
    this.wetCtx = this.wet.getContext('2d')!;
  }
  resize(width: number, height: number) {
    for (const c of [this.dry, this.wet]) {
      c.width = Math.max(1, Math.round(width));
      c.height = Math.max(1, Math.round(height));
    }
    this.dryBox = this.wetBox = null;
  }
  destroy() {
    for (const c of [this.dry, this.wet]) {
      dropCanvas(c);
      c.remove();
    }
  }

  begin(matrix: Matrix, style: Style, dark: boolean) {
    this.clear();
    this.matrix = matrix;
    this.style = style;
    this.colour = inkOn(style.colour, dark);
    this.last = [];
    // Pieces overlap, so they are drawn solid and the whole layer is see-through instead.
    this.dry.style.opacity = this.wet.style.opacity = String(ALPHA[style.tool]);
  }

  /** `samples` as stored: STRIDE numbers each, in page points. */
  add(samples: Samples) {
    for (let i = 0; i < samples.length; i += STRIDE) {
      const p = [...samples.subarray(i, i + STRIDE)];
      const b = this.last.at(-1);
      const a = this.last.at(-2);
      if (!b) this.segment(this.dryCtx, p, p, p);
      else this.segment(this.dryCtx, a ? middle(a, b) : b, b, middle(b, p));
      this.last = [...this.last.slice(-1), p];
    }
    this.dryBox = union(this.dryBox, samplesBox(samples));
  }

  /** The unfinished end, and a guess at what comes next. */
  tail(guessed: Samples) {
    this.wipe(this.wetCtx);
    const [a, b] = [this.last.at(-2), this.last.at(-1)];
    if (!b) return;
    if (a) this.segment(this.wetCtx, middle(a, b), b, b);
    let from = b;
    let area = samplesBox(Float32Array.from([...(a ?? b), ...b]));
    for (let i = 0; i < guessed.length; i += STRIDE) {
      const p = [...guessed.subarray(i, i + STRIDE)];
      this.segment(this.wetCtx, from, middle(from, p), p);
      from = p;
      area = union(area, { x: p[0]!, y: p[1]!, width: 0, height: 0 })!;
    }
    this.wetBox = area;
  }

  private segment(ctx: CanvasRenderingContext2D, a: number[], c: number[], b: number[]) {
    ctx.setTransform(...this.matrix);
    ctx.strokeStyle = ctx.fillStyle = this.colour;
    const dir = Math.atan2(b[1]! - a[1]!, b[0]! - a[0]!);
    const w = widthAt(this.style, (a[2]! + b[2]!) / 2, (a[3]! + b[3]!) / 2, dir);
    ctx.lineWidth = w;
    ctx.lineCap = this.style.tool === 'highlighter' ? 'butt' : 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    if (a[0] === b[0] && a[1] === b[1]) {
      if (this.style.tool === 'highlighter') return;
      ctx.arc(a[0]!, a[1]!, w / 2, 0, 2 * Math.PI);
      ctx.fill();
      return;
    }
    ctx.moveTo(a[0]!, a[1]!);
    ctx.quadraticCurveTo(c[0]!, c[1]!, b[0]!, b[1]!);
    ctx.stroke();
  }

  /** Swap the drawing for a clean shape. */
  shape(s: Parameters<typeof look>[0]) {
    this.wipe(this.dryCtx);
    this.wipe(this.wetCtx);
    this.dryCtx.setTransform(...this.matrix);
    new CanvasSurface(this.dryCtx).shape({ ...look(s), alpha: 1 }, this.colour);
    const box = samplesBox(s.points);
    this.dryBox = grow(box, Math.max(box.width, box.height) + s.style.width * 5);
  }

  /** A line that is not ink: the lasso, tape being laid, or a laser. Points are in page points. */
  guide(matrix: Matrix, points: readonly Point[], o: { colour: string; width: number; dash?: number[]; close?: boolean; alpha?: number }) {
    this.wipe(this.wetCtx);
    if (points.length < 2) return;
    this.matrix = matrix;
    this.wet.style.opacity = '1';
    const ctx = this.wetCtx;
    const k = 1 / scaleOf(matrix);
    ctx.setTransform(...matrix);
    ctx.globalAlpha = o.alpha ?? 1;
    ctx.strokeStyle = o.colour;
    ctx.lineWidth = o.width;
    ctx.lineCap = ctx.lineJoin = 'round';
    ctx.setLineDash((o.dash ?? []).map((d) => d * k));
    ctx.beginPath();
    points.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
    if (o.close) ctx.closePath();
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;
    this.wetBox = grow(samplesBox(Float32Array.from(points.flatMap((p) => [p.x, p.y, 0, 0, 0, 0]))), o.width);
  }
  /** A fading trail. Each point carries how much of it is left, from 1 to 0. */
  trail(matrix: Matrix, points: readonly (Point & { left: number })[], width: number) {
    this.wipe(this.wetCtx);
    if (points.length < 2) return;
    this.matrix = matrix;
    this.wet.style.opacity = '1';
    const ctx = this.wetCtx;
    ctx.setTransform(...matrix);
    ctx.strokeStyle = '#ff2a1f';
    ctx.lineCap = 'round';
    for (let i = 1; i < points.length; i++) {
      const [a, b] = [points[i - 1]!, points[i]!];
      ctx.globalAlpha = Math.max(0, b.left);
      ctx.lineWidth = width * (0.4 + 0.6 * b.left);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    this.wetBox = grow(samplesBox(Float32Array.from(points.flatMap((p) => [p.x, p.y, 0, 0, 0, 0]))), width);
  }

  clear() {
    this.wipe(this.dryCtx);
    this.wipe(this.wetCtx);
    this.last = [];
  }

  /** Clear only what was drawn on. Clearing a whole screen on every move is slow on older iPads. */
  private wipe(ctx: CanvasRenderingContext2D) {
    const isDry = ctx === this.dryCtx;
    const box = isDry ? this.dryBox : this.wetBox;
    if (!box) return;
    const pad = Math.max(this.style.width * 6, 8) + 4 / scaleOf(this.matrix);
    ctx.setTransform(...this.matrix);
    const g = grow(box, pad);
    ctx.clearRect(g.x, g.y, g.width, g.height);
    if (isDry) this.dryBox = null;
    else this.wetBox = null;
  }
}

const middle = (a: number[], b: number[]) => a.map((v, i) => (v + b[i]!) / 2);
