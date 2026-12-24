import type { PageColour, PageTemplate } from '@uninote/core';
import type { PageDoc } from './doc';
import { overlaps } from './geometry';
import { Hand, type HandEvents, type HandOptions } from './hand';
import { Input, listen, type PointerLike } from './input';
import { apply, invert, LiveInk, type Matrix } from './live';
import { CanvasSurface, dropCanvas, makeCanvas, paintAll, paintPaper, type Pictures } from './paint';
import type { ElementId, Point, Rect } from './types';

export interface PadPage {
  width: number;
  height: number;
  template: PageTemplate;
  colour: PageColour;
}

export interface PadOptions {
  hand: HandOptions;
  /** The part of the page to show, in page points. It fills the pad's width. */
  area: Rect;
  /** Draw the paper too. Leave off when something else is underneath. */
  paper: PadPage | null;
  pictures?: Pictures;
  revealed?: ReadonlySet<ElementId>;
  /**
   * `writing`: takes everything, like the zoom box.
   * `over`: only the pencil writes, and fingers still scroll what is underneath.
   */
  touch: 'writing' | 'over';
  readOnly?: boolean;
}

/** One page, or part of one, to write on at a fixed size. Used by the zoom box and on top of documents. */
export class Pad {
  readonly hand: Hand;
  private readonly host: HTMLElement;
  private readonly base: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly live: LiveInk;
  private readonly doc: PageDoc;
  private options: PadOptions;
  private scale = 1;
  private ratio = 1;
  private readonly stops: (() => void)[] = [];
  private queued = 0;

  constructor(host: HTMLElement, doc: PageDoc, options: PadOptions, events: HandEvents & { moved?: (page: Point) => void }) {
    this.host = host;
    this.doc = doc;
    this.options = options;
    this.base = makeCanvas(1, 1);
    this.base.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none';
    this.base.setAttribute('aria-hidden', 'true');
    host.append(this.base);
    this.ctx = this.base.getContext('2d')!;
    this.live = new LiveInk(host, 1, 1);
    this.hand = new Hand(options.hand, events);
    const input = new Input({
      down: (r, { eraser }) => {
        if (this.options.readOnly) return;
        const box = host.getBoundingClientRect();
        this.hand.down({
          doc, live: this.live, ratio: this.ratio, dark: this.options.paper?.colour === 'dark', matrix: this.matrix,
          toCanvas: (p) => ({ x: (p.x - box.left) * this.ratio, y: (p.y - box.top) * this.ratio }),
        }, r, { eraser });
      },
      move: (points, guessed) => {
        this.hand.move(points, guessed);
        const box = host.getBoundingClientRect();
        const last = points.at(-1)!;
        events.moved?.(apply(invert(this.matrix), { x: (last.x - box.left) * this.ratio, y: (last.y - box.top) * this.ratio }));
      },
      up: (cut) => {
        this.hand.up(cut);
        this.paint();
      },
      abort: () => this.hand.abort(),
      view: () => undefined,
      viewEnd: () => undefined,
      viewCancel: () => undefined,
      tap: () => undefined,
    }, { fingerDraws: options.touch === 'writing' });
    this.stops.push(options.touch === 'writing' ? listen(host, input) : listenForPencil(host, input));
    const watcher = new ResizeObserver(() => this.resize());
    watcher.observe(host);
    this.stops.push(() => watcher.disconnect(), doc.onChange(({ dirty }) => dirty && overlaps(dirty, this.options.area) && this.draw()));
    this.resize();
  }

  private get matrix(): Matrix {
    const k = this.scale * this.ratio;
    return [k, 0, 0, k, -this.options.area.x * k, -this.options.area.y * k];
  }

  update(next: Partial<PadOptions>) {
    this.options = { ...this.options, ...next };
    if (next.hand) this.hand.options = next.hand;
    this.resize();
  }

  private resize() {
    const { width, height } = this.host.getBoundingClientRect();
    if (!width || !height) return;
    this.scale = width / this.options.area.width;
    // A document page zoomed far in would need a huge canvas, and Safari refuses those outright.
    this.ratio = Math.min(2, devicePixelRatio || 1, Math.sqrt(12_000_000 / (width * height)));
    const [w, h] = [Math.round(width * this.ratio), Math.round(height * this.ratio)];
    if (this.base.width !== w || this.base.height !== h) {
      this.base.width = w;
      this.base.height = h;
      this.live.resize(w, h);
    }
    this.paint();
  }

  draw() {
    this.queued ||= requestAnimationFrame(() => this.paint());
  }
  private paint() {
    cancelAnimationFrame(this.queued);
    this.queued = 0;
    const { ctx } = this;
    const { area, paper, pictures, revealed, hand } = this.options;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.base.width, this.base.height);
    ctx.setTransform(...this.matrix);
    const surface = new CanvasSurface(ctx, pictures);
    if (paper) paintPaper(surface, paper, area);
    paintAll(surface, this.doc.near(area), { dark: paper?.colour === 'dark', hidden: hand.hidden, ...(revealed ? { revealed } : {}) });
  }

  destroy() {
    this.hand.up(true);
    cancelAnimationFrame(this.queued);
    for (const stop of this.stops) stop();
    this.live.destroy();
    dropCanvas(this.base);
    this.base.remove();
  }
}

/** Takes the pencil and mouse, and leaves fingers to scroll and zoom the document underneath. */
function listenForPencil(el: HTMLElement, input: Input): () => void {
  const stop = new AbortController();
  const { signal } = stop;
  el.style.touchAction = 'pan-x pan-y pinch-zoom';
  el.style.setProperty('-webkit-user-select', 'none');
  el.style.setProperty('user-select', 'none');
  for (const type of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel'] as const) {
    el.addEventListener(type, (e) => {
      if (e.pointerType === 'touch') return;
      if (type === 'pointerdown') {
        e.preventDefault();
        try {
          el.setPointerCapture(e.pointerId);
        } catch {
          // The pointer has already gone.
        }
      }
      input.handle(e as unknown as PointerLike);
    }, { signal });
  }
  // Safari scrolls with the pencil too, unless its touches are stopped one by one.
  for (const type of ['touchstart', 'touchmove'] as const) {
    el.addEventListener(type, (e) => {
      const pencil = [...e.changedTouches].some((t) => (t as Touch & { touchType?: string }).touchType === 'stylus');
      if ((pencil || input.busy) && e.cancelable) e.preventDefault();
    }, { signal, passive: false });
  }
  el.addEventListener('contextmenu', (e) => e.preventDefault(), { signal });
  return () => stop.abort();
}
