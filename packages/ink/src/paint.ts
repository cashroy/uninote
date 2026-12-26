import type { InkPage, PageColour } from '@uninote/core';
import { inkOn, type Look, look } from './brush';
import { bounds, LINE_HEIGHT, LINK_HEIGHT, textLines } from './geometry';
import { PAPER, templateLines } from './templates';
import type { Colour, Element, ElementId, Rect, Stroke } from './types';

/** Somewhere a page can be drawn: a canvas or a PDF. */
export interface Surface {
  shape(look: Look, colour: Colour): void;
  /** Leaves a gap when the picture is not on this device. */
  image(file: string, box: Rect): void;
  text(lines: string[], x: number, y: number, size: number, colour: Colour, bold?: boolean): void;
  measure(text: string, size: number): number;
}

export interface PaintOptions {
  dark: boolean;
  /** Tape that has been tapped shows what is under it. */
  revealed?: ReadonlySet<ElementId>;
  /** Not drawn, for example because they are being moved. */
  without?: ReadonlySet<ElementId>;
  /** By layer: true leaves it out. */
  hidden?: readonly boolean[];
  /** Only what was on the page at this moment, for playing a page back. */
  until?: number;
}

const box = (r: Rect, radius: number): Look['build'] => (p) => {
  const { x, y, width: w, height: h } = r;
  const k = radius * 0.45;
  p.moveTo(x + radius, y);
  p.lineTo(x + w - radius, y);
  p.bezierCurveTo(x + w - k, y, x + w, y + k, x + w, y + radius);
  p.lineTo(x + w, y + h - radius);
  p.bezierCurveTo(x + w, y + h - k, x + w - k, y + h, x + w - radius, y + h);
  p.lineTo(x + radius, y + h);
  p.bezierCurveTo(x + k, y + h, x, y + h - k, x, y + h - radius);
  p.lineTo(x, y + radius);
  p.bezierCurveTo(x, y + k, x + k, y, x + radius, y);
  p.closePath();
};

/** A stroke never changes, and it is drawn once for every tile it crosses. */
const looks = new WeakMap<Stroke, Look>();
const paths = new WeakMap<Look, Path2D>();
function lookOf(e: Stroke): Look {
  let known = looks.get(e);
  if (!known) looks.set(e, (known = look(e)));
  return known;
}

export function paintElement(s: Surface, e: Element, { dark, revealed }: PaintOptions) {
  switch (e.kind) {
    case 'stroke':
      return s.shape(lookOf(e), inkOn(e.style.colour, dark));
    case 'tape': {
      const open = revealed?.has(e.id);
      const line = (width: number): Look => ({
        how: 'stroke', width, alpha: open ? 0.22 : 1, flat: true,
        build: (p) => {
          p.moveTo(e.x1, e.y1);
          p.lineTo(e.x2, e.y2);
        },
      });
      return s.shape(line(e.width), e.colour);
    }
    case 'text':
      return s.text(textLines(e.text, e.width, e.size, (t) => s.measure(t, e.size)), e.x, e.y, e.size, inkOn(e.colour, dark));
    case 'image':
      return s.image(e.file, e);
    case 'link': {
      const r = { x: e.x, y: e.y, width: e.width, height: LINK_HEIGHT };
      s.shape({ how: 'fill', width: 0, alpha: 1, build: box(r, 8) }, dark ? '#34363c' : '#eceef2');
      let label = e.label;
      while (label.length > 1 && s.measure(label, 14) > e.width - 26) label = `${label.slice(0, -2).trimEnd()}…`;
      return s.text([label], e.x + 13, e.y + (LINK_HEIGHT - 14 * LINE_HEIGHT) / 2, 14, dark ? '#f2f2f2' : '#0b0b0b', true);
    }
  }
}

const order = (e: Element) => (e.kind === 'image' ? 0 : e.kind === 'stroke' && e.style.tool === 'highlighter' ? 1 : e.kind === 'tape' ? 3 : 2);
/** Layer by layer: pictures, then highlighter so it never covers ink, then writing, then tape. Expects oldest first. */
export function paintAll(s: Surface, elements: readonly Element[], options: PaintOptions) {
  for (const layer of [0, 1]) {
    if (options.hidden?.[layer]) continue;
    for (const turn of [0, 1, 2, 3]) {
      for (const e of elements) if (e.layer === layer && order(e) === turn && !options.without?.has(e.id) && !(options.until !== undefined && e.at > options.until)) paintElement(s, e, options);
    }
  }
}

export function paintPaper(s: Surface, page: { template: InkPage['template']; colour: PageColour; width: number; height: number }, area: Rect) {
  s.shape({ how: 'fill', width: 0, alpha: 1, build: (p) => {
    p.moveTo(area.x, area.y);
    p.lineTo(area.x + area.width, area.y);
    p.lineTo(area.x + area.width, area.y + area.height);
    p.lineTo(area.x, area.y + area.height);
    p.closePath();
  } }, PAPER[page.colour]);
  for (const l of templateLines(page.template, page.colour, page.width, page.height, area.y, area.y + area.height)) {
    s.shape({ how: l.filled ? 'fill' : 'stroke', width: l.width, alpha: 1, flat: true, build: l.build }, l.colour);
  }
}

export type Canvas = HTMLCanvasElement | OffscreenCanvas;
export type Context = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

export const makeCanvas = (width: number, height: number): HTMLCanvasElement => {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(width));
  c.height = Math.max(1, Math.round(height));
  return c;
};
/** Safari keeps the memory of a canvas for a long time unless it is made tiny first. */
export function dropCanvas(c: Canvas) {
  c.width = c.height = 1;
}

/** Pictures already decoded, by file id. */
export type Pictures = ReadonlyMap<string, CanvasImageSource>;

const grains = new Map<Colour, HTMLCanvasElement>();
/** Ink with specks of paper showing through, for pencil. */
function grainTile(colour: Colour): HTMLCanvasElement {
  const known = grains.get(colour);
  if (known) return known;
  const tile = makeCanvas(96, 96);
  const g = tile.getContext('2d')!;
  g.fillStyle = colour;
  let seed = 7;
  for (let i = 0; i < 96 * 96; i++) {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    g.globalAlpha = ((seed >> 16) & 255) / 255 > 0.6 ? 0.45 : 1;
    g.fillRect(i % 96, Math.floor(i / 96), 1, 1);
  }
  if (grains.size > 24) grains.clear();
  grains.set(colour, tile);
  return tile;
}

export const FONT = "'LT Superior', system-ui, sans-serif";

export class CanvasSurface implements Surface {
  readonly ctx: Context;
  private readonly pictures: Pictures;
  /** Everything this much paler, for writing that is still to come in a replay. */
  fade = 1;
  constructor(ctx: Context, pictures: Pictures = new Map()) {
    this.ctx = ctx;
    this.pictures = pictures;
  }
  shape(l: Look, colour: Colour) {
    const { ctx } = this;
    let path = paths.get(l);
    if (!path) {
      path = new Path2D();
      l.build(path);
      paths.set(l, path);
    }
    ctx.globalAlpha = l.alpha * this.fade;
    if (l.how === 'fill') {
      ctx.fillStyle = (l.grain && this.grain(colour)) || colour;
      ctx.fill(path);
    } else {
      ctx.strokeStyle = colour;
      ctx.lineWidth = l.width;
      ctx.lineCap = l.flat ? 'butt' : 'round';
      ctx.lineJoin = 'round';
      ctx.stroke(path);
    }
    ctx.globalAlpha = 1;
  }
  private grain(colour: Colour) {
    const pattern = this.ctx.createPattern(grainTile(colour), 'repeat');
    pattern?.setTransform?.(new DOMMatrix([0.4, 0, 0, 0.4, 0, 0]));
    return pattern;
  }
  image(file: string, r: Rect) {
    const { ctx } = this;
    const source = this.pictures.get(file);
    ctx.globalAlpha = this.fade;
    if (source) ctx.drawImage(source, r.x, r.y, r.width, r.height);
    else {
      ctx.fillStyle = 'rgba(128,128,128,.16)';
      ctx.fillRect(r.x, r.y, r.width, r.height);
    }
    ctx.globalAlpha = 1;
  }
  private font(size: number, bold?: boolean) {
    this.ctx.font = `${bold ? 600 : 400} ${size}px ${FONT}`;
  }
  text(lines: string[], x: number, y: number, size: number, colour: Colour, bold?: boolean) {
    this.font(size, bold);
    this.ctx.fillStyle = colour;
    this.ctx.textBaseline = 'alphabetic';
    this.ctx.globalAlpha = this.fade;
    lines.forEach((line, i) => this.ctx.fillText(line, x, y + size * (LINE_HEIGHT * i + 1.02)));
    this.ctx.globalAlpha = 1;
  }
  measure(text: string, size: number) {
    this.font(size);
    return this.ctx.measureText(text).width;
  }
}

export interface RenderOptions extends PaintOptions {
  pictures?: Pictures;
  /** Leave the page itself out, for writing that sits on a document. */
  clear?: boolean;
  /** A page of a document to draw in place of the paper, and the part of the page it covers. */
  under?: { image: CanvasImageSource; area: Rect } | null;
}

/** Part of a page as a picture. Used for thumbnails, cards and handing writing to a reader. */
export function renderRegion(
  elements: readonly Element[], page: { template: InkPage['template']; colour: PageColour; width: number; height: number },
  area: Rect, scale: number, { pictures, clear, under, ...options }: Partial<RenderOptions> = {},
): HTMLCanvasElement {
  const c = makeCanvas(area.width * scale, area.height * scale);
  const ctx = c.getContext('2d')!;
  ctx.setTransform(scale, 0, 0, scale, -area.x * scale, -area.y * scale);
  const s = new CanvasSurface(ctx, pictures);
  if (under) ctx.drawImage(under.image, under.area.x, under.area.y, under.area.width, under.area.height);
  else if (!clear) paintPaper(s, page, area);
  paintAll(s, elements, { dark: page.colour === 'dark', ...options });
  return c;
}

export { bounds };
