import type { InkPage } from '@uninote/core';
import type { PageDoc } from './doc';
import { bounds, type Change, grow, inside, overlaps, transformed, union, unionAll } from './geometry';
import { type Desk, Hand, type HandOptions } from './hand';
import { Input, type InputHandler, listen, type Reading } from './input';
import { apply, invert, LiveInk, type Matrix } from './live';
import { CanvasSurface, dropCanvas, makeCanvas, paintAll, paintPaper, type Pictures, renderRegion } from './paint';
import type { PageSession } from './session';
import { PAPER } from './templates';
import type { Element, ElementId, LinkBox, NewElement, Point, Rect, Tape, TextBox } from './types';
import { Backdrop, type Under, type UnderPage } from './under';

export type PageView = Pick<InkPage, 'id' | 'width' | 'height' | 'template' | 'colour' | 'turned'>;

export interface Selection {
  pageId: string;
  ids: ElementId[];
}

export interface BoardOptions {
  pages: readonly PageView[];
  layout: 'pages' | 'endless';
  open: (pageId: string) => Promise<PageSession>;
  hand: HandOptions;
  fingerDraws: boolean;
  /** Decoded pictures. Call `picturesChanged` after adding some. */
  pictures: Pictures;
  /** Look, with nothing that can be changed. */
  readOnly?: boolean;
  /** A document to write on. Its pages are shown in place of paper. Stays the same for as long as the board is there. */
  under?: Under;
}

export interface BoardEvents {
  /** The view, selection, undo state or page has changed. Read what you need from the board. */
  change?: () => void;
  type?: (at: { pageId: string; x: number; y: number }, existing: TextBox | null) => void;
  link?: (link: LinkBox) => void;
  refused?: (why: 'locked' | 'hidden') => void;
  /** Tapped with a finger, or with anything while only moving, for example to hear what was being said then. Return true if you used it. */
  element?: (e: Element, pageId: string) => boolean;
  failed?: (error: unknown) => void;
  /** Fingers moved the page. */
  moved?: () => void;
}

const GAP = 16;
const TILE = 512;
/** About 80 MB of tiles. Old iPads close a page that uses much more. */
const MAX_TILES = 80;
/** Time for drawing tiles in one frame, so that scrolling never waits for ink. */
const BUDGET = 7;
const KEEP_OPEN = 10;
/** Blank room kept below the last line of an endless page. */
const ROOM = 700;

interface Tile {
  canvas: HTMLCanvasElement;
  page: string;
  scale: number;
  col: number;
  row: number;
  /** Part of the page to draw again, or null when up to date. */
  stale: Rect | null;
  used: number;
}
interface Placed extends PageView {
  /** In page points at no zoom, before turning. */
  x: number;
  y: number;
  /** Size on the board, after turning. */
  w: number;
  h: number;
  inner: Matrix;
}
interface Open {
  session: PageSession | null;
  ready: Promise<PageSession>;
  stop: (() => void) | null;
  used: number;
}

const times = (m: Matrix, n: Matrix): Matrix => [
  m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5],
];
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

/**
 * A stack of pages you can write on, scroll and zoom. Owns its canvases and all pointer input, and
 * draws only what is on screen.
 */
export class Board {
  readonly el: HTMLDivElement;
  readonly hand: Hand;
  readonly input: Input;
  private readonly base: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly live: LiveInk;
  private readonly events: BoardEvents;
  private options: BoardOptions;
  private placed: Placed[] = [];
  private view = { scale: 0, x: 0, y: 0 };
  private size = { width: 1, height: 1 };
  private corner = { x: 0, y: 0 };
  private ratio = 1;
  private sharp = 0;
  private tiles = new Map<string, Tile>();
  private spare: HTMLCanvasElement[] = [];
  private readonly docs = new Map<string, Open>();
  private frame = 0;
  private clock = 0;
  private settle: ReturnType<typeof setTimeout> | undefined;
  private glide = 0;
  private before: typeof this.view | null = null;
  private undoPages: string[] = [];
  private redoPages: string[] = [];
  private chosen: Selection | null = null;
  private drag: { from: Point; change: Change; how: 'move' | 'size'; page: Placed; box: Rect; sprite: HTMLCanvasElement } | null = null;
  /** The page last written on. */
  private working: Placed | null = null;
  private penRested: ReturnType<typeof setTimeout> | undefined;
  private penBusy = false;
  private panning = false;
  /** How far the page was moved since the press, to tell a tap. */
  private panned = 0;
  private later: ReadonlySet<ElementId> = new Set();
  private straight: { x: number; y: number; angle: number } | null = null;
  private rulerDrag: Point | null = null;
  private last: Point = { x: 0, y: 0 };
  readonly revealed = new Set<ElementId>();
  private readonly stops: (() => void)[] = [];
  private readonly backdrop: Backdrop | null;
  private gone = false;
  /** Times of drawing, for measuring. */
  readonly timing = { frames: [] as number[], tiles: 0 };

  constructor(host: HTMLElement, options: BoardOptions, events: BoardEvents) {
    this.options = options;
    this.events = events;
    this.backdrop = options.under ? new Backdrop(options.under, () => this.draw()) : null;
    this.el = document.createElement('div');
    this.el.style.cssText = 'position:absolute;inset:0;overflow:hidden;contain:strict;cursor:crosshair';
    host.append(this.el);
    this.base = makeCanvas(1, 1);
    this.base.style.cssText = 'position:absolute;inset:0;width:100%;height:100%';
    this.base.setAttribute('aria-hidden', 'true');
    this.el.append(this.base);
    this.ctx = this.base.getContext('2d')!;
    this.live = new LiveInk(this.el, 1, 1);
    this.hand = new Hand(options.hand, {
      done: () => this.noteStep(this.working!.id),
      link: (link) => events.link?.(link),
      select: (ids) => this.select(ids.length ? { pageId: this.working!.id, ids } : null),
      type: (at, existing) => events.type?.({ pageId: this.working!.id, ...at }, existing),
      tape: (tape) => this.toggleTape(tape),
      refused: (why) => events.refused?.(why),
    });
    this.input = new Input(this.handler(), { fingerDraws: options.fingerDraws });
    this.stops.push(listen(this.el, this.input));
    const watcher = new ResizeObserver(() => this.resize());
    watcher.observe(this.el);
    this.stops.push(() => watcher.disconnect());
    const wheel = (e: WheelEvent) => this.wheel(e);
    this.el.addEventListener('wheel', wheel, { passive: false });
    this.lay();
    this.resize();
  }

  destroy() {
    this.gone = true;
    this.hand.up(true);
    for (const stop of this.stops) stop();
    cancelAnimationFrame(this.frame);
    cancelAnimationFrame(this.glide);
    clearTimeout(this.settle);
    for (const id of [...this.docs.keys()]) void this.closePage(id);
    for (const t of this.tiles.values()) dropCanvas(t.canvas);
    this.spare.forEach(dropCanvas);
    this.live.destroy();
    this.backdrop?.close();
    dropCanvas(this.base);
    this.el.remove();
  }

  update(next: Partial<BoardOptions>) {
    const was = this.options;
    this.options = { ...was, ...next };
    if (next.fingerDraws !== undefined) this.input.options.fingerDraws = next.fingerDraws;
    if (next.hand) {
      this.hand.options = next.hand;
      if (String(next.hand.hidden) !== String(was.hand.hidden)) this.redraw();
      this.el.style.cursor = next.hand.tool.kind === 'pan' ? 'grab' : next.hand.tool.kind === 'text' ? 'text' : 'crosshair';
      if (next.hand.tool.kind !== was.hand.tool.kind && next.hand.tool.kind !== 'lasso') this.select(null);
    }
    if (next.pages && next.pages !== was.pages) {
      const old = new Map(this.placed.map((p) => [p.id, p]));
      const wasFit = Math.abs(this.view.scale - this.fitScale) < 0.01;
      this.lay();
      // A page turned on its side can change what fits.
      if (wasFit) this.view.scale = this.sharp = this.fitScale;
      for (const p of this.placed) {
        const o = old.get(p.id);
        if (o && (o.template !== p.template || o.colour !== p.colour || o.width !== p.width || o.height !== p.height)) this.stale(p.id, null);
      }
      for (const id of [...this.docs.keys()]) if (!this.placed.some((p) => p.id === id)) void this.closePage(id);
      if (this.chosen && !this.placed.some((p) => p.id === this.chosen!.pageId)) this.select(null);
      this.hold();
      this.draw();
      this.changed();
    }
  }
  picturesChanged() {
    this.redraw();
  }
  private redraw() {
    for (const p of this.placed) this.stale(p.id, null);
    this.draw();
  }

  // ---- where things are ----

  private lay() {
    let y = GAP;
    const before = new Map(this.placed.map((p) => [p.id, p.height]));
    const widest = Math.max(1, ...this.options.pages.map((p) => (p.turned % 180 ? p.height : p.width)));
    this.placed = this.options.pages.map((p) => {
      const height = this.options.layout === 'endless' ? Math.max(p.height, this.reach(p.id) + ROOM) : p.height;
      const [w, h] = p.turned % 180 ? [height, p.width] : [p.width, height];
      const inner: Matrix = p.turned === 90 ? [0, 1, -1, 0, w, 0] : p.turned === 180 ? [-1, 0, 0, -1, w, h] : p.turned === 270 ? [0, -1, 1, 0, 0, h] : [1, 0, 0, 1, 0, 0];
      const at: Placed = { ...p, height, x: (widest - w) / 2, y, w, h, inner };
      y += h + GAP;
      return at;
    });
    // An endless page that grew needs its lines where the page used to stop.
    for (const p of this.placed) {
      const was = before.get(p.id);
      if (was !== undefined && was !== p.height) this.stale(p.id, { x: 0, y: Math.min(was, p.height) - 80, width: p.width, height: Math.abs(p.height - was) + 80 });
    }
  }
  private reach(id: string) {
    const all = this.docs.get(id)?.session?.doc.extent();
    return all ? all.y + all.height : 0;
  }
  private get whole() {
    const last = this.placed.at(-1);
    return { width: Math.max(1, ...this.placed.map((p) => p.x + p.w)), height: last ? last.y + last.h + GAP : 1 };
  }
  /** Page points to screen pixels within the board. */
  private toScreen(p: Placed): Matrix {
    const { scale, x, y } = this.view;
    return times([scale, 0, 0, scale, x + p.x * scale, y + p.y * scale], p.inner);
  }
  private at(x: number, y: number): Placed | undefined {
    const { scale, x: vx, y: vy } = this.view;
    const [px, py] = [(x - vx) / scale, (y - vy) / scale];
    return this.placed.find((p) => inside({ x: p.x, y: p.y - GAP / 2, width: p.w, height: p.h + GAP }, px, py)) ??
      this.placed.find((p) => py >= p.y - GAP / 2 && py <= p.y + p.h + GAP / 2);
  }
  get scale() {
    return this.view.scale;
  }
  get fitScale() {
    return Math.min(1.9, (this.size.width - (this.size.width < 600 ? 0 : 32)) / this.whole.width);
  }
  /** Which page is in the middle of the window, from 0. */
  get current(): number {
    const mid = (this.size.height / 2 - this.view.y) / this.view.scale;
    const i = this.placed.findIndex((p) => mid < p.y + p.h + GAP / 2);
    return i < 0 ? this.placed.length - 1 : i;
  }
  get pageCount() {
    return this.placed.length;
  }

  private resize() {
    const r = this.el.getBoundingClientRect();
    if (!r.width || !r.height) return;
    const wasFit = !this.view.scale || Math.abs(this.view.scale - this.fitScale) < 0.01;
    const top = this.view.scale ? -this.view.y / this.view.scale : 0;
    const middle = this.view.scale ? (this.size.width / 2 - this.view.x) / this.view.scale : 0;
    this.corner = { x: r.left, y: r.top };
    const same = this.size.width === r.width && this.size.height === r.height && this.view.scale;
    if (same) return;
    this.size = { width: r.width, height: r.height };
    // Above 2 nobody sees the difference, and memory grows with the square.
    this.ratio = Math.min(2, devicePixelRatio || 1);
    this.base.width = Math.round(r.width * this.ratio);
    this.base.height = Math.round(r.height * this.ratio);
    this.live.resize(this.base.width, this.base.height);
    if (wasFit) this.view.scale = this.fitScale;
    this.view.y = -top * this.view.scale;
    this.view.x = this.size.width / 2 - middle * this.view.scale;
    this.sharp = this.view.scale;
    this.hold();
    this.paint();
    this.changed();
  }

  /** Keep the pages on screen. */
  private hold() {
    const { width, height } = this.whole;
    const v = this.view;
    v.scale = clamp(v.scale, Math.min(0.35, this.fitScale * 0.5), 8);
    const [w, h] = [width * v.scale, height * v.scale];
    v.x = w <= this.size.width ? (this.size.width - w) / 2 : clamp(v.x, this.size.width - w, 0);
    v.y = h <= this.size.height ? Math.min(GAP, (this.size.height - h) / 2) : clamp(v.y, this.size.height - h - 120, 0);
  }
  private shift(dx: number, dy: number, by: number, x: number, y: number) {
    const v = this.view;
    const scale = clamp(v.scale * by, Math.min(0.35, this.fitScale * 0.5), 8);
    const k = scale / v.scale;
    v.x = x - (x - dx - v.x) * k;
    v.y = y - (y - dy - v.y) * k;
    v.scale = scale;
    this.hold();
    this.draw();
    if (k !== 1) {
      clearTimeout(this.settle);
      this.settle = setTimeout(() => this.sharpen(), 140);
    }
    this.changed();
  }
  private sharpen() {
    this.sharp = this.view.scale;
    this.draw();
  }
  /** Zoom about the middle of the window. */
  zoomBy(k: number) {
    this.shift(0, 0, k, this.size.width / 2, this.size.height / 2);
  }
  zoomFit() {
    this.zoomBy(this.fitScale / this.view.scale);
  }
  /** Show one whole page, for presenting. */
  fitPage(index: number) {
    const p = this.placed[clamp(index, 0, this.placed.length - 1)];
    if (!p) return;
    const scale = Math.min(this.size.width / p.w, this.size.height / p.h);
    this.stopGlide();
    this.view = { scale, x: this.size.width / 2 - (p.x + p.w / 2) * scale, y: this.size.height / 2 - (p.y + p.h / 2) * scale };
    this.sharp = scale;
    this.draw();
    this.changed();
  }
  scrollBy(dx: number, dy: number) {
    this.shift(-dx, -dy, 1, 0, 0);
  }
  get height() {
    return this.size.height;
  }
  goTo(index: number, y = 0) {
    const p = this.placed[clamp(index, 0, this.placed.length - 1)];
    if (!p) return;
    this.stopGlide();
    this.view.y = -(p.y + y - GAP) * this.view.scale;
    this.hold();
    this.draw();
    this.changed();
  }

  private wheel(e: WheelEvent) {
    e.preventDefault();
    const unit = e.deltaMode === 1 ? 18 : e.deltaMode === 2 ? this.size.height : 1;
    const [x, y] = [e.clientX - this.corner.x, e.clientY - this.corner.y];
    if (e.ctrlKey || e.metaKey) this.shift(0, 0, Math.exp(-clamp(e.deltaY * unit, -60, 60) * 0.008), x, y);
    else if (e.shiftKey && !e.deltaX) this.shift(-e.deltaY * unit, 0, 1, x, y);
    else this.shift(-e.deltaX * unit, -e.deltaY * unit, 1, x, y);
  }
  private stopGlide() {
    cancelAnimationFrame(this.glide);
    this.glide = 0;
  }

  // ---- input ----

  private spot = (r: { x: number; y: number }): Point => ({ x: r.x - this.corner.x, y: r.y - this.corner.y });
  private toPage(p: Placed, at: Point): Point {
    return apply(invert(this.toScreen(p)), at);
  }
  private desk(p: Placed, doc: PageDoc): Desk {
    const r = this.ratio;
    return {
      doc, live: this.live, ratio: r, dark: p.colour === 'dark', matrix: times([r, 0, 0, r, 0, 0], this.toScreen(p)),
      toCanvas: (q) => ({ x: (q.x - this.corner.x) * r, y: (q.y - this.corner.y) * r }),
    };
  }

  private handler(): InputHandler {
    return {
      down: (r, { eraser, by }) => this.penDown(r, eraser, by),
      move: (points, guessed) => this.penMove(points, guessed),
      up: (cut) => this.penUp(cut),
      abort: () => {
        if (this.drag || this.rulerDrag || this.panning) return this.penUp(true);
        this.hand.abort();
        this.draw();
      },
      view: (dx, dy, scale, x, y) => {
        this.before ??= { ...this.view };
        const at = this.spot({ x, y });
        if (this.straight && this.onRuler(at)) {
          this.straight = { ...this.straight, x: this.straight.x + dx, y: this.straight.y + dy };
          return this.changed();
        }
        this.shift(dx, dy, scale, at.x, at.y);
      },
      viewEnd: ({ x, y }) => {
        this.before = null;
        this.events.moved?.();
        if (Math.hypot(x, y) > 0.15) this.slide(x, y);
      },
      viewCancel: () => {
        if (this.before) this.view = this.before;
        this.before = null;
        this.draw();
        this.changed();
      },
      tap: (fingers, x, y) => {
        if (this.options.readOnly) return;
        if (fingers === 2) this.undo();
        else if (fingers === 3) this.redo();
        else if (fingers === 1) this.fingerTap(this.spot({ x, y }));
      },
    };
  }

  private slide(vx: number, vy: number) {
    let last = performance.now();
    const step = (now: number) => {
      const dt = Math.min(40, now - last);
      last = now;
      const { x, y } = this.view;
      this.shift(vx * dt, vy * dt, 1, 0, 0);
      const k = Math.exp(-dt / 320);
      vx *= k;
      vy *= k;
      const moved = Math.abs(this.view.x - x) + Math.abs(this.view.y - y) > 0.01;
      this.glide = moved && Math.hypot(vx, vy) > 0.02 ? requestAnimationFrame(step) : 0;
    };
    this.glide = requestAnimationFrame(step);
  }

  private penDown(r: Reading, eraser: boolean, by: 'pen' | 'mouse' | 'touch') {
    this.stopGlide();
    // The board may have moved without changing size.
    const { left, top } = this.el.getBoundingClientRect();
    this.corner = { x: left, y: top };
    const at = this.spot(r);
    this.last = at;
    if (this.options.readOnly && this.options.hand.tool.kind !== 'laser' || this.options.hand.tool.kind === 'pan') {
      this.panning = true;
      this.panned = 0;
      return;
    }
    if (this.straight && this.onRuler(at)) {
      this.rulerDrag = at;
      return;
    }
    if (this.chosen && this.startDrag(at)) return;
    if (this.chosen) this.select(null);
    const page = this.at(at.x, at.y);
    const doc = page && this.docs.get(page.id)?.session?.doc;
    if (!page || !doc) return;
    this.working = page;
    clearTimeout(this.penRested);
    this.penBusy = true;
    this.hand.edge = this.straight && this.options.hand.tool.kind === 'write' ? this.edgeFor(at, page) : null;
    this.hand.down(this.desk(page, doc), r, { eraser });
    void by;
  }
  private penMove(points: Reading[], guessed: Reading[]) {
    const at = this.spot(points.at(-1)!);
    const [dx, dy] = [at.x - this.last.x, at.y - this.last.y];
    this.last = at;
    if (this.panning) {
      this.panned += Math.abs(dx) + Math.abs(dy);
      return this.shift(dx, dy, 1, 0, 0);
    }
    if (this.rulerDrag && this.straight) {
      this.straight = { ...this.straight, x: this.straight.x + dx, y: this.straight.y + dy };
      return this.changed();
    }
    if (this.drag) return this.moveDrag(at);
    this.hand.move(points, guessed);
  }
  private penUp(cut: boolean) {
    // The next stroke usually starts at once, and must not wait for anything.
    clearTimeout(this.penRested);
    this.penRested = setTimeout(() => {
      this.penBusy = false;
      this.draw();
    }, 500);
    if (this.panning) {
      this.panning = false;
      if (!cut && this.panned < 6 && !this.options.readOnly) this.fingerTap(this.last);
      return;
    }
    if (this.rulerDrag) {
      this.rulerDrag = null;
      return;
    }
    if (this.drag) return this.endDrag();
    this.hand.up(cut);
    // The finished stroke and the cleared live layer reach the screen together.
    this.paint();
  }

  private fingerTap(at: Point) {
    const page = this.at(at.x, at.y);
    const doc = page && this.docs.get(page.id)?.session?.doc;
    if (!page || !doc) return;
    const p = this.toPage(page, at);
    const reach = 10 / this.view.scale;
    const near = doc.near(grow({ ...p, width: 0, height: 0 }, reach)).filter((e) => !this.options.hand.hidden[e.layer]).reverse();
    const tape = near.find((e): e is Tape => e.kind === 'tape');
    if (tape) return this.toggleTape(tape);
    const link = near.find((e): e is LinkBox => e.kind === 'link');
    if (link) return this.events.link?.(link);
    if (this.chosen) this.select(null);
    const e = near[0];
    if (e) this.events.element?.(e, page.id);
  }

  // ---- pages in memory ----

  doc(pageId: string): PageDoc | undefined {
    return this.docs.get(pageId)?.session?.doc;
  }
  /** The page's writing, once it has loaded. */
  whenOpen(pageId: string): Promise<PageSession> {
    return this.load(pageId).ready;
  }
  private load(id: string): Open {
    const known = this.docs.get(id);
    if (known) {
      known.used = ++this.clock;
      return known;
    }
    const entry: Open = { session: null, stop: null, used: ++this.clock, ready: this.options.open(id) };
    this.docs.set(id, entry);
    entry.ready.then((session) => {
      if (this.gone || this.docs.get(id) !== entry) return void session.close();
      entry.session = session;
      entry.stop = session.doc.onChange(({ dirty, remote }) => {
        if (dirty) this.stale(id, dirty);
        if (this.options.layout === 'endless') this.lay();
        if (remote && this.chosen?.pageId === id) {
          const left = this.chosen.ids.filter((e) => session.doc.get(e));
          if (left.length !== this.chosen.ids.length) this.select(left.length ? { pageId: id, ids: left } : null);
        }
        this.draw();
        this.changed();
      });
      if (this.options.layout === 'endless') this.lay();
      this.stale(id, null);
      this.draw();
      this.changed();
    }, (error) => {
      // Kept as failed, or every frame would try again.
      if (!this.gone) this.events.failed?.(error);
    });
    return entry;
  }
  private async closePage(id: string) {
    const entry = this.docs.get(id);
    if (!entry) return;
    this.docs.delete(id);
    entry.stop?.();
    this.undoPages = this.undoPages.filter((p) => p !== id);
    this.redoPages = this.redoPages.filter((p) => p !== id);
    await (await entry.ready.catch(() => null))?.close();
  }
  private closeFar(near: ReadonlySet<string>) {
    if (this.docs.size <= KEEP_OPEN) return;
    const recent = new Set(this.undoPages.slice(-50));
    const old = [...this.docs].filter(([id, d]) => !near.has(id) && !recent.has(id) && d.session).sort((a, b) => a[1].used - b[1].used);
    for (const [id] of old.slice(0, this.docs.size - KEEP_OPEN)) void this.closePage(id);
  }
  /** Save everything now. */
  async flush() {
    await Promise.all([...this.docs.values()].map((d) => d.session?.flush()));
  }

  // ---- undo ----

  /** Something was done on a page outside the board, such as in the zoom box, which undo should take back. */
  noteStep(pageId: string) {
    this.undoPages.push(pageId);
    this.redoPages = [];
    this.changed();
  }
  get canUndo() {
    return this.undoPages.length > 0;
  }
  get canRedo() {
    return this.redoPages.length > 0;
  }
  undo() {
    this.step(this.undoPages, this.redoPages, 'undo');
  }
  redo() {
    this.step(this.redoPages, this.undoPages, 'redo');
  }
  private step(from: string[], to: string[], what: 'undo' | 'redo') {
    const id = from.pop();
    if (!id) return;
    this.select(null);
    if (this.doc(id)?.[what]()) to.push(id);
    const i = this.placed.findIndex((p) => p.id === id);
    const p = this.placed[i];
    // Never change something out of sight.
    if (p && !this.visible().includes(p)) this.goTo(i);
    this.changed();
  }
  /** Change a page as one step. */
  change(pageId: string, add: readonly NewElement[], remove: Iterable<ElementId> = []): Element[] {
    const doc = this.doc(pageId);
    if (!doc) return [];
    const ids = [...remove];
    const made = doc.change(add, ids);
    if (made.length || ids.length) this.noteStep(pageId);
    return made;
  }

  // ---- selection ----

  get selection(): (Selection & { box: Rect; elements: Element[] }) | null {
    const s = this.chosen;
    const page = s && this.placed.find((p) => p.id === s.pageId);
    const doc = s && this.doc(s.pageId);
    if (!page || !doc) return null;
    const elements = s.ids.flatMap((id) => doc.get(id) ?? []);
    const area = this.drag ? this.dragged(this.drag) : unionAll(elements.map(bounds));
    return area && { ...s, elements, box: this.screenBox(page, area) };
  }
  /** A place on a page, in pixels within the board. */
  toBoard(pageId: string, at: Point): Point | null {
    const p = this.placed.find((q) => q.id === pageId);
    return p ? apply(this.toScreen(p), at) : null;
  }
  /** A part of a page, in pixels within the board. */
  screenBox(page: PageView | string, r: Rect): Rect {
    const p = this.placed.find((q) => q.id === (typeof page === 'string' ? page : page.id))!;
    const m = this.toScreen(p);
    const [a, b] = [apply(m, r), apply(m, { x: r.x + r.width, y: r.y + r.height })];
    return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width: Math.abs(a.x - b.x), height: Math.abs(a.y - b.y) };
  }
  select(next: Selection | null) {
    if (!next && !this.chosen) return;
    this.chosen = next;
    this.changed();
  }
  selectAll() {
    const page = this.placed[this.current];
    const doc = page && this.doc(page.id);
    const { hidden, locked } = this.options.hand;
    if (doc) this.select({ pageId: page.id, ids: doc.all().filter((e) => !hidden[e.layer] && !locked[e.layer]).map((e) => e.id) });
  }
  /** Replace what is selected with changed copies, which stay selected. */
  editSelection(edit: (e: Element) => Element | null) {
    const s = this.selection;
    if (!s) return;
    const next = s.elements.flatMap((e) => {
      const made = edit(e);
      return made ? [without(made)] : [];
    });
    const made = this.change(s.pageId, next, s.ids);
    this.select(made.length ? { pageId: s.pageId, ids: made.map((e) => e.id) } : null);
  }
  deleteSelection() {
    const s = this.chosen;
    if (!s) return;
    this.select(null);
    this.change(s.pageId, [], s.ids);
  }
  /** Add elements to the page on screen, a little away from where they were, and select them. */
  paste(elements: readonly NewElement[], { offset = 18 } = {}) {
    const page = this.placed[this.current];
    if (!page || !elements.length) return;
    const now = Date.now();
    const box = unionAll(elements.map((e) => bounds(e as Element)))!;
    // Somewhere it can be seen.
    const view = this.toPage(page, { x: this.size.width / 2, y: this.size.height / 2 });
    const seen = overlaps(this.screenBox(page, box), { x: 0, y: 0, ...this.size });
    const [dx, dy] = seen ? [offset, offset] : [view.x - box.x - box.width / 2, view.y - box.y - box.height / 2];
    const made = this.change(page.id, elements.map((e, i) => ({ ...transformed(e as Element, { dx, dy, scale: 1, fromX: 0, fromY: 0 }), at: now + i * 10 })));
    this.select({ pageId: page.id, ids: made.map((e) => e.id) });
  }
  /** The middle of the window, as a place on a page. */
  middle(): { pageId: string; x: number; y: number } | null {
    const page = this.placed[this.current];
    return page ? { pageId: page.id, ...this.toPage(page, { x: this.size.width / 2, y: this.size.height * 0.4 }) } : null;
  }

  private dragged({ box, change: c }: { box: Rect; change: Change }): Rect {
    return { x: (box.x - c.fromX) * c.scale + c.fromX + c.dx, y: (box.y - c.fromY) * c.scale + c.fromY + c.dy, width: box.width * c.scale, height: box.height * c.scale };
  }
  private startDrag(at: Point): boolean {
    const s = this.selection!;
    if (!s) return false;
    const page = this.placed.find((p) => p.id === s.pageId)!;
    const b = s.box;
    const size = Math.hypot(at.x - b.x - b.width, at.y - b.y - b.height) < 26;
    if (!size && !inside(grow(b, 10), at.x, at.y)) return false;
    const box = unionAll(s.elements.map(bounds))!;
    const area = grow(box, 2);
    const k = Math.min(this.view.scale * this.ratio, 2400 / Math.max(area.width, area.height));
    const sprite = renderRegion(s.elements, page, area, k, { clear: true, pictures: this.options.pictures, revealed: this.revealed });
    sprite.style.cssText = 'position:absolute;left:0;top:0;transform-origin:0 0;pointer-events:none';
    this.el.append(sprite);
    this.drag = { from: at, how: size ? 'size' : 'move', page, box, sprite, change: { dx: 0, dy: 0, scale: 1, fromX: box.x, fromY: box.y } };
    this.stale(page.id, box);
    this.placeSprite();
    this.paint();
    return true;
  }
  private placeSprite() {
    const d = this.drag!;
    const area = this.dragged({ box: grow(d.box, 2), change: d.change });
    const m = this.toScreen(d.page);
    const o = apply(m, area);
    const k = area.width / d.sprite.width;
    d.sprite.style.transform = `matrix(${m[0] * k},${m[1] * k},${m[2] * k},${m[3] * k},${o.x},${o.y})`;
  }
  private moveDrag(at: Point) {
    const d = this.drag!;
    const [a, b] = [this.toPage(d.page, d.from), this.toPage(d.page, at)];
    if (d.how === 'move') d.change = { ...d.change, dx: b.x - a.x, dy: b.y - a.y };
    else {
      const across = d.box.width ** 2 + d.box.height ** 2 || 1;
      d.change = { ...d.change, scale: clamp(1 + ((b.x - a.x) * d.box.width + (b.y - a.y) * d.box.height) / across, 0.1, 10) };
    }
    this.placeSprite();
    this.changed();
  }
  private endDrag() {
    const d = this.drag!;
    this.drag = null;
    const { dx, dy, scale } = d.change;
    if (Math.hypot(dx, dy) > 0.3 || Math.abs(scale - 1) > 0.005) this.editSelection((e) => transformed(e, d.change));
    else this.stale(d.page.id, d.box);
    this.paint();
    d.sprite.remove();
    dropCanvas(d.sprite);
    this.changed();
  }

  // ---- tape ----

  private toggleTape(tape: Tape) {
    if (!this.revealed.delete(tape.id)) this.revealed.add(tape.id);
    for (const p of this.placed) if (this.doc(p.id)?.get(tape.id)) this.stale(p.id, bounds(tape));
    this.draw();
    this.changed();
  }
  /** Every tape on the pages that are open. */
  tapes(): Tape[] {
    return this.placed.flatMap((p) => this.doc(p.id)?.all().filter((e): e is Tape => e.kind === 'tape') ?? []);
  }
  showTape(show: boolean) {
    this.revealed.clear();
    if (show) for (const t of this.tapes()) this.revealed.add(t.id);
    this.redraw();
    this.changed();
  }

  // ---- playing back ----

  /** Every page that is in memory. */
  open(): [string, PageDoc][] {
    return [...this.docs].flatMap(([id, d]): [string, PageDoc][] => (d.session ? [[id, d.session.doc]] : []));
  }
  /** Shows these faintly, as writing that is still to come. */
  setLater(next: ReadonlySet<ElementId>) {
    const was = this.later;
    this.later = next;
    let any = false;
    for (const [page, doc] of this.open()) {
      let area: Rect | null = null;
      for (const [a, b] of [[was, next], [next, was]] as const) for (const id of a) if (!b.has(id)) area = union(area, doc.box(id) ?? null);
      if (area) [any] = [true, this.stale(page, area)];
    }
    if (any) this.draw();
  }

  // ---- ruler ----

  static readonly RULER = 72;
  get ruler() {
    return this.straight;
  }
  setRuler(next: { x: number; y: number; angle: number } | null) {
    this.straight = next;
    this.changed();
  }
  toggleRuler() {
    this.setRuler(this.straight ? null : { x: this.size.width / 2, y: this.size.height / 2, angle: 0 });
  }
  private across(p: Point) {
    const r = this.straight!;
    return -(p.x - r.x) * Math.sin(r.angle) + (p.y - r.y) * Math.cos(r.angle);
  }
  private onRuler(p: Point) {
    return Math.abs(this.across(p)) < Board.RULER / 2 - 8;
  }
  /** Near an edge of the ruler, the pencil runs along it. */
  private edgeFor(at: Point, page: Placed): ((p: Point) => Point) | null {
    const r = this.straight!;
    const d = this.across(at);
    if (Math.abs(Math.abs(d) - Board.RULER / 2) > 24) return null;
    const off = Math.sign(d) * (Board.RULER / 2 + 1);
    const m = this.toScreen(page);
    const back = invert(m);
    const [c, s] = [Math.cos(r.angle), Math.sin(r.angle)];
    return (p) => {
      const q = apply(m, p);
      const along = (q.x - r.x) * c + (q.y - r.y) * s;
      return apply(back, { x: r.x + along * c - off * s, y: r.y + along * s + off * c });
    };
  }

  // ---- drawing ----

  private changed() {
    if (!this.gone) this.events.change?.();
  }
  private stale(page: string, area: Rect | null) {
    for (const t of this.tiles.values()) {
      if (t.page !== page) continue;
      const own = this.tileArea(t);
      if (area && !overlaps(own, area)) continue;
      t.stale = area ? union(t.stale, area) : own;
    }
  }
  private tileArea(t: Pick<Tile, 'scale' | 'col' | 'row'>): Rect {
    const size = TILE / t.scale;
    return { x: t.col * size, y: t.row * size, width: size, height: size };
  }
  private visible(): Placed[] {
    const { scale, y } = this.view;
    return this.placed.filter((p) => (p.y + p.h) * scale + y > 0 && p.y * scale + y < this.size.height);
  }

  draw() {
    if (this.frame || this.gone) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      this.paint();
    });
  }

  private paint() {
    if (this.gone || !this.view.scale) return;
    cancelAnimationFrame(this.frame);
    this.frame = 0;
    const started = performance.now();
    const { ctx, ratio } = this;
    const { width, height } = this.size;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.base.width, this.base.height);
    const shown = this.visible();
    const near = new Set<string>();
    const wanted: Omit<Tile, 'canvas' | 'stale' | 'used'>[] = [];
    const behind: UnderPage[] = [];
    this.clock++;
    let more = false;
    const scale = this.sharp * ratio;

    for (const p of shown) {
      near.add(p.id);
      const m = times([ratio, 0, 0, ratio, 0, 0], this.toScreen(p));
      ctx.setTransform(...m);
      const isUnder = this.backdrop?.has(p.id);
      if (isUnder) this.backdrop!.paint(ctx, p, m);
      else {
        ctx.fillStyle = PAPER[p.colour];
        ctx.fillRect(0, 0, p.width, p.height);
      }
      const back = invert(this.toScreen(p));
      const [a, b] = [apply(back, { x: 0, y: 0 }), apply(back, { x: width, y: height })];
      const seen: Rect = { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width: Math.abs(a.x - b.x), height: Math.abs(a.y - b.y) };
      if (isUnder) behind.push({ ...p, seen });
      const size = TILE / scale;
      const [c0, c1] = [Math.floor(Math.max(0, seen.x) / size), Math.floor((Math.min(p.width, seen.x + seen.width) - 0.01) / size)];
      const [r0, r1] = [Math.floor(Math.max(0, seen.y) / size), Math.floor((Math.min(p.height, seen.y + seen.height) - 0.01) / size)];
      const tiles: Tile[] = [];
      let missing = false;
      for (let row = r0; row <= r1; row++) {
        for (let col = c0; col <= c1; col++) {
          let tile = this.tiles.get(key(p.id, scale, col, row));
          if (tile?.stale || !tile) {
            // Mending a tile is quick. A new one can wait for a frame with time to spare.
            if (tile || performance.now() - started < BUDGET) tile = this.renderTile(p, { page: p.id, scale, col, row });
            else {
              wanted.push({ page: p.id, scale, col, row });
              missing = more = true;
              continue;
            }
          }
          tile.used = this.clock;
          tiles.push(tile);
        }
      }
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, p.width, p.height);
      ctx.clip();
      if (missing) {
        for (const t of this.tiles.values()) {
          if (t.page !== p.id || t.scale === scale || !overlaps(this.tileArea(t), seen)) continue;
          this.stamp(t);
          t.used = this.clock;
        }
      }
      for (const t of tiles) this.stamp(t);
      ctx.restore();
    }

    // Have the next page ready before it is needed.
    const first = this.placed.indexOf(shown[0]!);
    for (const p of [...shown, this.placed[first + shown.length], this.placed[first - 1]]) {
      if (!p) continue;
      near.add(p.id);
      this.load(p.id);
      if (this.backdrop?.has(p.id) && !behind.some((b) => b.id === p.id)) behind.push({ ...p, seen: null });
    }
    this.closeFar(near);
    this.backdrop?.want(behind, scale, this.penBusy);
    // Then the part of the page about to scroll in, a tile at a time, in frames with little else to do.
    if (!more && performance.now() - started < BUDGET / 2) more = this.drawAhead(scale);
    this.trim();
    if (more) this.draw();
    const { frames } = this.timing;
    if (frames.length < 5000) frames.push(performance.now() - started);
  }

  /** Draws one tile just outside the window. False when there are none left to draw. */
  private drawAhead(scale: number): boolean {
    const { width, height } = this.size;
    const { scale: zoom, y } = this.view;
    // Zoomed far in there would be too many to keep.
    if (this.penBusy || this.drag || this.before || width * height * this.ratio ** 2 * 2.2 > TILE * TILE * MAX_TILES * 0.7) return false;
    const reach = height * 0.6;
    for (const p of this.placed) {
      if (p.turned || (p.y + p.h) * zoom + y < -reach || p.y * zoom + y > height + reach || !this.doc(p.id)) continue;
      const back = invert(this.toScreen(p));
      const [a, b] = [apply(back, { x: 0, y: -reach }), apply(back, { x: width, y: height + reach })];
      const size = TILE / scale;
      const [c1, r1] = [Math.floor((Math.min(p.width, b.x) - 0.01) / size), Math.floor((Math.min(p.height, b.y) - 0.01) / size)];
      for (let row = Math.floor(Math.max(0, a.y) / size); row <= r1; row++) {
        for (let col = Math.floor(Math.max(0, a.x) / size); col <= c1; col++) {
          const tile = this.tiles.get(key(p.id, scale, col, row));
          if (tile && !tile.stale) {
            tile.used = this.clock;
            continue;
          }
          this.renderTile(p, { page: p.id, scale, col, row });
          return true;
        }
      }
    }
    return false;
  }

  private stamp(t: Tile) {
    const a = this.tileArea(t);
    this.ctx.drawImage(t.canvas, a.x, a.y, a.width, a.height);
  }

  private renderTile(p: Placed, at: Pick<Tile, 'page' | 'scale' | 'col' | 'row'>): Tile {
    const name = key(at.page, at.scale, at.col, at.row);
    let tile = this.tiles.get(name);
    const whole = this.tileArea(at);
    if (!tile) {
      const canvas = this.spare.pop() ?? makeCanvas(TILE, TILE);
      tile = { ...at, canvas, stale: whole, used: this.clock };
      this.tiles.set(name, tile);
    }
    const ctx = tile.canvas.getContext('2d')!;
    ctx.save();
    ctx.setTransform(at.scale, 0, 0, at.scale, -whole.x * at.scale, -whole.y * at.scale);
    // Only the part that changed, on whole pixels so that no seam shows.
    const px = (v: number, up: boolean) => (up ? Math.ceil(v * at.scale + 1) : Math.floor(v * at.scale - 1)) / at.scale;
    const s = tile.stale!;
    const area = { x: Math.max(whole.x, px(s.x, false)), y: Math.max(whole.y, px(s.y, false)), width: 0, height: 0 };
    area.width = Math.min(whole.x + whole.width, px(s.x + s.width, true)) - area.x;
    area.height = Math.min(whole.y + whole.height, px(s.y + s.height, true)) - area.y;
    ctx.beginPath();
    ctx.rect(area.x, area.y, area.width, area.height);
    ctx.clip();
    const surface = new CanvasSurface(ctx, this.options.pictures);
    if (this.backdrop?.has(p.id)) ctx.clearRect(area.x, area.y, area.width, area.height);
    else paintPaper(surface, p, area);
    const doc = this.docs.get(p.id)?.session?.doc;
    if (doc) {
      const moving = this.drag && this.chosen?.pageId === p.id ? new Set(this.chosen.ids) : undefined;
      const options = { dark: p.colour === 'dark', revealed: this.revealed, hidden: this.options.hand.hidden, ...(moving ? { without: moving } : {}) };
      const near = doc.near(area);
      if (this.later.size) {
        surface.fade = 0.16;
        paintAll(surface, near.filter((e) => this.later.has(e.id)), options);
        surface.fade = 1;
      }
      paintAll(surface, this.later.size ? near.filter((e) => !this.later.has(e.id)) : near, options);
    }
    ctx.restore();
    tile.stale = null;
    this.timing.tiles++;
    return tile;
  }

  private trim() {
    if (this.tiles.size <= MAX_TILES) return;
    const old = [...this.tiles].filter(([, t]) => t.used < this.clock).sort((a, b) => a[1].used - b[1].used);
    for (const [name, t] of old.slice(0, this.tiles.size - MAX_TILES)) {
      this.tiles.delete(name);
      if (this.spare.length < 12) this.spare.push(t.canvas);
      else dropCanvas(t.canvas);
    }
  }
}

const key = (page: string, scale: number, col: number, row: number) => `${page}/${scale.toFixed(4)}/${col}/${row}`;
/** An element ready to be added again as a new one. */
export function without(e: Element): NewElement {
  const { id: _, ...rest } = e;
  return rest as NewElement;
}
