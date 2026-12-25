import type { Matrix } from './live';
import { type Context, dropCanvas } from './paint';
import type { Rect } from './types';

/** Draws the pages of a document that is being written on. The ink never touches the document. */
export interface Under {
  /** Whether this page shows a page of the document. The others have paper of their own. */
  has(pageId: string): boolean;
  /**
   * Part of a page as a picture, `scale` pixels to a point. Null when `signal` stopped it. While `hold` says true, a
   * pencil is on the glass, so it should let go of the processor and carry on later.
   */
  render(pageId: string, area: Rect, scale: number, o: { signal: AbortSignal; hold: () => boolean }): Promise<HTMLCanvasElement | null>;
}

export interface UnderPage {
  id: string;
  width: number;
  height: number;
  /** The part on screen, in page points. Null for a page that may be next. */
  seen: Rect | null;
}

interface Sheet {
  canvas: HTMLCanvasElement;
  area: Rect;
  scale: number;
}
interface Job {
  page: UnderPage;
  how: 'whole' | 'part';
  area: Rect;
  scale: number;
}

/** Pixels in a picture of a whole page: about 10 MB. Few are kept, because an iPad closes a page that uses much more. */
const WHOLE = 2_500_000;
/** Pixels in the sharp picture of the part on screen. */
const PART = 8_000_000;
/** Stretching a picture this much is hard to see. */
const SOFT = 1.25;
const TRIES = 2;

const holds = (a: Rect, b: Rect) => a.x <= b.x + 0.5 && a.y <= b.y + 0.5 && a.x + a.width >= b.x + b.width - 0.5 && a.y + a.height >= b.y + b.height - 0.5;
function clip(r: Rect, p: { width: number; height: number }): Rect {
  const [x, y] = [Math.max(0, r.x), Math.max(0, r.y)];
  return { x, y, width: Math.max(0, Math.min(p.width, r.x + r.width) - x), height: Math.max(0, Math.min(p.height, r.y + r.height) - y) };
}

/**
 * Keeps pictures of the document pages near the screen: a whole one of each, and a sharp one of the part being looked
 * at once it is zoomed in. One is made at a time, the most needed first, and what scrolls away is let go.
 */
export class Backdrop {
  private readonly under: Under;
  private readonly ready: () => void;
  private readonly whole = new Map<string, Sheet>();
  private readonly part = new Map<string, Sheet>();
  private readonly failed = new Map<string, number>();
  private running: (Job & { stop: AbortController }) | null = null;
  private busy = false;
  private closed = false;

  /** `ready` is called when there is something new to paint. */
  constructor(under: Under, ready: () => void) {
    this.under = under;
    this.ready = ready;
  }

  has(id: string) {
    return this.under.has(id);
  }
  /** How much is kept, in pixels. */
  get pixels() {
    return [...this.whole.values(), ...this.part.values()].reduce((n, s) => n + s.canvas.width * s.canvas.height, 0);
  }

  /** Paint what there is of a page. White until its picture is made. */
  paint(ctx: Context, page: { id: string; width: number; height: number }, matrix: Matrix) {
    ctx.setTransform(...matrix);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, page.width, page.height);
    for (const s of [this.whole.get(page.id), this.part.get(page.id)]) if (s) ctx.drawImage(s.canvas, s.area.x, s.area.y, s.area.width, s.area.height);
  }

  /** Say which pages are on screen or next, the most needed first, and how many pixels a point covers. */
  want(pages: readonly UnderPage[], scale: number, busy: boolean) {
    this.busy = busy;
    const near = new Set(pages.map((p) => p.id));
    const jobs: Job[] = [];
    const later: Job[] = [];
    for (const [id, s] of this.whole) if (!near.has(id)) this.drop(this.whole, id, s);
    for (const p of pages) {
      if (!this.under.has(p.id) || (this.failed.get(p.id) ?? 0) >= TRIES) continue;
      const whole = this.whole.get(p.id);
      const all = { x: 0, y: 0, width: p.width, height: p.height };
      if (!whole) (p.seen ? jobs : later).push({ page: p, how: 'whole', area: all, scale: Math.min(Math.sqrt(WHOLE / (p.width * p.height)), Math.max(1, scale)) });
      const part = this.part.get(p.id);
      const seen = p.seen && clip(p.seen, p);
      if (!seen?.width || !seen.height || !whole || scale <= whole.scale * SOFT) {
        if (part && (!p.seen || whole)) this.drop(this.part, p.id, part);
        continue;
      }
      const area = clip({ x: seen.x - seen.width * 0.2, y: seen.y - seen.height * 0.2, width: seen.width * 1.4, height: seen.height * 1.4 }, p);
      const sharp = Math.min(scale, Math.sqrt(PART / (area.width * area.height)));
      if (!part || !holds(part.area, seen) || part.scale < sharp / SOFT || part.scale > sharp * 2) later.unshift({ page: p, how: 'part', area, scale: sharp });
    }
    for (const [id, s] of this.part) if (!near.has(id)) this.drop(this.part, id, s);
    const next = jobs[0] ?? later[0];
    const now = this.running;
    if (now) {
      // Carry on if it is still of use. A page with nothing to show goes first.
      const useful = [...jobs, ...later].some((j) => j.page.id === now.page.id && j.how === now.how && (j.how === 'whole' || (j.page.seen && holds(now.area, clip(j.page.seen, j.page)) && now.scale > j.scale / SOFT)));
      if (useful && !(now.how === 'part' && jobs.length)) return;
      now.stop.abort();
      this.running = null;
    }
    // While writing, only what is still blank.
    if (next && (!busy || jobs.length)) void this.make(next);
  }

  private async make(job: Job) {
    const mine = { ...job, stop: new AbortController() };
    this.running = mine;
    let canvas: HTMLCanvasElement | null = null;
    const { id } = job.page;
    try {
      canvas = await this.under.render(id, job.area, job.scale, { signal: mine.stop.signal, hold: () => this.busy });
    } catch (error) {
      if (!mine.stop.signal.aborted) {
        console.warn('A page of this document could not be drawn.', error);
        this.failed.set(id, (this.failed.get(id) ?? 0) + 1);
      }
    }
    if (this.closed || this.running !== mine) return void (canvas && dropCanvas(canvas));
    this.running = null;
    if (canvas) {
      const list = this[job.how];
      const old = list.get(id);
      list.set(id, { canvas, area: job.area, scale: job.scale });
      if (old) dropCanvas(old.canvas);
    }
    this.ready();
  }

  private drop(list: Map<string, Sheet>, id: string, s: Sheet) {
    list.delete(id);
    dropCanvas(s.canvas);
  }
  close() {
    this.closed = true;
    this.running?.stop.abort();
    for (const list of [this.whole, this.part]) for (const [id, s] of list) this.drop(list, id, s);
  }
}
