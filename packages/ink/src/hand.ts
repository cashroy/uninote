import { smooth } from './brush';
import { thin } from './codec';
import type { PageDoc } from './doc';
import { bounds, enclosed, grow, inside, overlaps, samplesBox, touches } from './geometry';
import { eraseAlong, type EraseMode } from './erase';
import type { Reading } from './input';
import { apply, invert, type LiveInk, type Matrix, scaleOf } from './live';
import { type Clean, follow, isScratch, recognise } from './shapes';
import { type Colour, type Element, type ElementId, type Layer, type LinkBox, type Point, type Samples, STRIDE, type Style, type Tape, type TextBox } from './types';

export type ToolState =
  | { kind: 'write'; style: Style }
  | { kind: 'erase'; mode: EraseMode; /** Across, in screen pixels. */ size: number }
  | { kind: 'lasso' }
  | { kind: 'tape'; colour: Colour; width: number }
  | { kind: 'text' }
  | { kind: 'laser' }
  /** Moves the page, whatever touches it. */
  | { kind: 'pan' };

export interface HandOptions {
  tool: ToolState;
  layer: Layer;
  hidden: readonly [boolean, boolean];
  locked: readonly [boolean, boolean];
  /** Draw and hold for a clean shape, or to pick up what was circled. */
  hold: boolean;
  scratch: boolean;
  /** Draw a little ahead of the pencil, to hide the delay. Off until measured on a real iPad. */
  ahead: boolean;
}

export const DEFAULT_OPTIONS: HandOptions = {
  tool: { kind: 'write', style: { tool: 'pen', colour: '#0b0b0b', width: 1.4 } },
  layer: 0, hidden: [false, false], locked: [false, false], hold: true, scratch: true, ahead: false,
};

/** Where the hand is working: one page, and how it is shown. */
export interface Desk {
  doc: PageDoc;
  live: LiveInk;
  /** From page points to pixels on the live canvases. */
  matrix: Matrix;
  /** From window coordinates to canvas pixels. */
  toCanvas(p: Point): Point;
  dark: boolean;
  /** Pixels on the canvas to one on the screen. */
  ratio: number;
}

export interface HandEvents {
  /** One thing was done, which one undo takes back. */
  done(): void;
  select(ids: ElementId[]): void;
  /** Tapped to type here, or tapped some text to change it. */
  type(at: Point, existing: TextBox | null): void;
  tape(tape: Tape): void;
  /** Tapped a link while writing. */
  link?(link: LinkBox): void;
  /** The layer is locked or hidden, so nothing was drawn. */
  refused(why: 'locked' | 'hidden'): void;
}

const HOLD = 550;
/** Quicker than this is a letter, however much it looks like a scribble. */
const SCRATCH = 250;
/** Movement, in screen pixels, that still counts as holding still. */
const STILL = 3.5;

/** Turns readings from the pencil into changes to a page, according to the tool in use. */
export class Hand {
  options: HandOptions;
  private readonly events: HandEvents;
  private desk: Desk | null = null;
  private back: Matrix = [1, 0, 0, 1, 0, 0];
  private samples: number[] = [];
  private path: Point[] = [];
  private startedAt = 0;
  private startTime = 0;
  private steps = 0;
  private tool: ToolState = DEFAULT_OPTIONS.tool;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private anchor: Point = { x: 0, y: 0 };
  private clean: { shape: Clean; from: Point } | null = null;
  private circled: ElementId[] | null = null;
  private trail: (Point & { at: number })[] = [];
  private fading = 0;
  /** Set to keep the pencil on a straight edge. Page points in and out. */
  edge: ((p: Point) => Point) | null = null;
  private readonly now: () => number;

  constructor(options: HandOptions, events: HandEvents, now: () => number = Date.now) {
    this.options = options;
    this.events = events;
    this.now = now;
  }

  get working() {
    return this.desk !== null;
  }
  private get scale() {
    return scaleOf(this.desk!.matrix) / this.desk!.ratio;
  }

  down(desk: Desk, at: Reading, { eraser = false } = {}) {
    if (this.desk) this.up(true);
    const o = this.options;
    this.tool = eraser && o.tool.kind !== 'erase' ? { kind: 'erase', mode: 'stroke', size: 20 } : o.tool;
    if (['write', 'tape', 'erase'].includes(this.tool.kind)) {
      // Drawing where it cannot be seen or kept would lose it, so say so instead.
      const why = this.tool.kind !== 'erase' && (o.hidden[o.layer] ? 'hidden' : o.locked[o.layer] ? 'locked' : null);
      if (why) return this.events.refused(why);
    }
    this.desk = desk;
    this.back = invert(desk.matrix);
    this.samples = [];
    this.path = [];
    this.steps = 0;
    this.clean = this.circled = null;
    this.startedAt = this.now();
    this.startTime = at.time;
    if (this.tool.kind === 'write') desk.live.begin(desk.matrix, this.tool.style, desk.dark);
    else desk.live.clear();
    this.take([at], []);
    this.anchor = { x: at.x, y: at.y };
    this.watchHold();
  }

  move(points: readonly Reading[], guessed: readonly Reading[] = []) {
    if (!this.desk || !points.length) return;
    const last = points.at(-1)!;
    if (Math.hypot(last.x - this.anchor.x, last.y - this.anchor.y) > STILL) {
      this.anchor = { x: last.x, y: last.y };
      if (!this.circled) this.watchHold();
    }
    if (this.clean) {
      const to = this.toPage(last);
      this.desk.live.shape({ ...this.shaped(follow(this.clean.shape, this.clean.from, to)) });
      this.path.push(to);
      return;
    }
    if (this.circled) return;
    this.take(points, guessed);
  }

  up(cut = false) {
    clearTimeout(this.timer);
    const desk = this.desk;
    if (!desk) return;
    this.desk = null;
    const { live, doc } = desk;
    const layer = this.options.layer;
    const tool = this.tool;
    if (tool.kind === 'erase') {
      if (this.steps) {
        doc.joinSteps(this.steps);
        this.events.done();
      }
    } else if (tool.kind === 'laser') {
      this.fade(live, desk.matrix);
      return;
    } else if (this.circled) {
      this.events.select(this.circled);
    } else if (tool.kind === 'write') {
      this.finishStroke(desk, tool.style, layer);
    } else if (this.isTap(desk)) {
      this.tapped(desk, tool);
    } else if (tool.kind === 'lasso') {
      this.events.select(this.inLoop(doc));
    } else if (tool.kind === 'tape') {
      const [a, b] = [this.path[0]!, this.path.at(-1)!];
      const level = Math.abs(b.y - a.y) < 0.12 * Math.abs(b.x - a.x);
      doc.change([{ kind: 'tape', layer, at: this.startedAt, colour: tool.colour, width: tool.width, x1: a.x, y1: a.y, x2: b.x, y2: level ? a.y : b.y }]);
      this.events.done();
    } else if (tool.kind === 'text') {
      this.events.type(this.path[0]!, null);
    }
    live.clear();
    void cut;
  }

  /** Forget this one: it turned out to be a pinch. */
  abort() {
    clearTimeout(this.timer);
    const desk = this.desk;
    if (!desk) return;
    this.desk = null;
    desk.live.clear();
    if (this.steps) {
      desk.doc.joinSteps(this.steps);
      desk.doc.undo();
    }
  }

  // ----

  private toPage(p: Point): Point {
    const at = apply(this.back, this.desk!.toCanvas(p));
    return this.edge ? this.edge(at) : at;
  }

  private pack(points: readonly Reading[]): Samples {
    const out = new Float32Array(points.length * STRIDE);
    points.forEach((r, i) => {
      const p = this.toPage(r);
      out.set([p.x, p.y, r.pressure, r.altitude, r.azimuth, r.time - this.startTime], i * STRIDE);
    });
    return out;
  }

  private take(points: readonly Reading[], guessed: readonly Reading[]) {
    const { live, doc, matrix } = this.desk!;
    const pages = points.map((p) => this.toPage(p));
    const before = this.path.at(-1) ?? pages[0]!;
    this.path.push(...pages);
    const tool = this.tool;
    switch (tool.kind) {
      case 'write': {
        const samples = this.pack(points);
        this.samples.push(...samples);
        live.add(samples);
        live.tail(this.options.ahead ? this.guess(guessed) : new Float32Array());
        break;
      }
      case 'erase': {
        let from = before;
        const radius = tool.size / 2 / this.scale;
        for (const p of pages) {
          if (eraseAlong(doc, from, p, radius, tool.mode, (e) => this.canChange(e))) this.steps++;
          from = p;
        }
        const at = pages.at(-1)!;
        const ring = Array.from({ length: 25 }, (_, i) => ({ x: at.x + radius * Math.cos((i * Math.PI) / 12), y: at.y + radius * Math.sin((i * Math.PI) / 12) }));
        live.guide(matrix, ring, { colour: 'rgba(128,128,128,.8)', width: 1.5 / this.scale });
        break;
      }
      case 'lasso':
        live.guide(matrix, this.path, { colour: '#e10600', width: 1.6 / this.scale, dash: [6 * this.desk!.ratio, 5 * this.desk!.ratio] });
        break;
      case 'tape':
        live.guide(matrix, [this.path[0]!, pages.at(-1)!], { colour: tool.colour, width: tool.width, alpha: 0.75 });
        break;
      case 'laser':
        this.trail.push(...pages.map((p) => ({ ...p, at: performance.now() })));
        this.fade(live, matrix);
    }
  }

  /** A frame's worth of extra ink. Uses the browser's guess when there is one, and stays careful at corners. */
  private guess(guessed: readonly Reading[]): Samples {
    const s = this.samples;
    const n = s.length / STRIDE;
    if (n < 4) return new Float32Array();
    const last = (n - 1) * STRIDE;
    if (guessed.length) {
      const near = guessed.filter((g) => g.time - this.startTime - s[last + 5]! <= 20);
      return this.pack(near.map((g) => ({ ...g, pressure: s[last + 2]! })));
    }
    const k = Math.min(n - 1, 6);
    const [a, m] = [(n - 1 - k) * STRIDE, (n - 1 - Math.floor(k / 2)) * STRIDE];
    const dt = s[last + 5]! - s[a + 5]!;
    if (dt <= 0 || dt > 120) return new Float32Array();
    const [ux, uy, vx, vy] = [s[m]! - s[a]!, s[m + 1]! - s[a + 1]!, s[last]! - s[m]!, s[last + 1]! - s[m + 1]!];
    const l = Math.hypot(ux, uy) * Math.hypot(vx, vy);
    const straight = l ? Math.max(0, (ux * vx + uy * vy) / l) : 0;
    const ms = 12 * straight * straight;
    const next = s.slice(last, last + STRIDE);
    next[0] = s[last]! + ((s[last]! - s[a]!) / dt) * ms;
    next[1] = s[last + 1]! + ((s[last + 1]! - s[a + 1]!) / dt) * ms;
    return Float32Array.from(next);
  }

  private canChange = (e: Element) => !this.options.hidden[e.layer] && !this.options.locked[e.layer];
  /** What a tap or a loop can reach. */
  private reach(doc: PageDoc, area = doc.extent()) {
    return area ? doc.near(area).filter(this.canChange) : [];
  }

  private isTap(desk: Desk) {
    const box = this.path.reduce((b, p) => ({ x0: Math.min(b.x0, p.x), x1: Math.max(b.x1, p.x), y0: Math.min(b.y0, p.y), y1: Math.max(b.y1, p.y) }), { x0: Infinity, x1: -Infinity, y0: Infinity, y1: -Infinity });
    return (Math.hypot(box.x1 - box.x0, box.y1 - box.y0) * scaleOf(desk.matrix)) / desk.ratio < 6;
  }

  private tapped(desk: Desk, tool: ToolState) {
    const at = this.path[0]!;
    const found = this.reach(desk.doc, grow({ ...at, width: 0, height: 0 }, 8)).filter((e) => touches(e, at, at, 6)).reverse();
    const tape = found.find((e) => e.kind === 'tape');
    if (tool.kind === 'text') {
      const text = found.find((e) => e.kind === 'text');
      return this.events.type(at, text ?? null);
    }
    if (tool.kind === 'tape' && tape) return this.events.tape(tape);
    if (tool.kind === 'lasso') this.events.select(found[0] ? [found[0].id] : []);
  }

  private inLoop(doc: PageDoc): ElementId[] {
    const box = samplesBox(Float32Array.from(this.path.flatMap((p) => [p.x, p.y, 0, 0, 0, 0])));
    return this.reach(doc, box).filter((e) => enclosed(e, this.path)).map((e) => e.id);
  }

  private shaped(clean: Clean) {
    const tool = this.tool as Extract<ToolState, { kind: 'write' }>;
    return { shape: clean.shape, points: clean.points, style: tool.style };
  }

  private finishStroke({ doc, live, matrix, ratio }: Desk, style: Style, layer: Layer) {
    const base = { kind: 'stroke' as const, layer, at: this.startedAt, style };
    if (this.clean) {
      const to = this.path.at(-1)!;
      const shape = follow(this.clean.shape, this.clean.from, to);
      doc.change([{ ...base, shape: shape.shape, points: shape.points }]);
      return this.events.done();
    }
    const raw = Float32Array.from(this.samples);
    const box = samplesBox(raw);
    const small = (Math.hypot(box.width, box.height) * scaleOf(matrix)) / ratio < 5;
    if (small && raw[raw.length - 1]! < 300) {
      // A tap on tape peels it back. Nobody means to put a dot there.
      const at = { x: raw[0]!, y: raw[1]! };
      const tape = doc.near(grow({ ...at, width: 0, height: 0 }, 2)).reverse().find((e): e is Tape => e.kind === 'tape' && !this.options.hidden[e.layer] && touches(e, at, at, 0));
      if (tape) return this.events.tape(tape);
      const link = this.events.link && doc.near({ ...at, width: 0, height: 0 }).reverse().find((e): e is LinkBox => e.kind === 'link' && !this.options.hidden[e.layer]);
      if (link) return this.events.link!(link);
    }
    if (this.options.scratch && raw[raw.length - 1]! >= SCRATCH && style.tool !== 'highlighter' && !this.edge && isScratch(raw)) {
      const under = this.scratched(doc, raw);
      if (under.length) {
        live.clear();
        doc.change([], under);
        return this.events.done();
      }
    }
    doc.change([{ ...base, shape: 'free', points: thin(smooth(raw)) }]);
    this.events.done();
  }

  /** What a scribble covers: ink it crosses several times, not something it only brushed. */
  private scratched(doc: PageDoc, raw: Samples): ElementId[] {
    const box = samplesBox(raw);
    const near = this.reach(doc, box).filter((e) => e.kind === 'stroke' && e.style.tool !== 'highlighter');
    return near.filter((e) => {
      const b = bounds(e);
      const mid = { x: b.x + b.width / 2, y: b.y + b.height / 2 };
      if (!inside(grow(box, 3), mid.x, mid.y) || !overlaps(b, box)) return false;
      let crossings = 0;
      for (let i = STRIDE; i < raw.length; i += STRIDE) {
        if (touches(e, { x: raw[i - STRIDE]!, y: raw[i - STRIDE + 1]! }, { x: raw[i]!, y: raw[i + 1]! }, 0.5)) crossings++;
        if (crossings > 2) return true;
      }
      return false;
    }).map((e) => e.id);
  }

  private watchHold() {
    clearTimeout(this.timer);
    if (!this.options.hold || this.tool.kind !== 'write' || this.clean) return;
    this.timer = setTimeout(() => this.held(), HOLD);
  }

  private held() {
    if (!this.desk || this.tool.kind !== 'write') return;
    const raw = Float32Array.from(this.samples);
    const size = Math.hypot(samplesBox(raw).width, samplesBox(raw).height) * this.scale;
    if (size < 24) return;
    const clean = recognise(raw);
    const [a, b] = [this.path[0]!, this.path.at(-1)!];
    const closed = Math.hypot(a.x - b.x, a.y - b.y) * this.scale < size * 0.3;
    if (closed) {
      const caught = this.inLoop(this.desk.doc);
      if (caught.length) {
        // Circled something and held: pick it up instead of drawing round it.
        this.circled = caught;
        this.desk.live.clear();
        this.desk.live.guide(this.desk.matrix, this.path, { colour: '#e10600', width: 1.6 / this.scale, dash: [6 * this.desk.ratio, 5 * this.desk.ratio], close: true });
        return;
      }
    }
    if (!clean) return;
    this.clean = { shape: clean, from: b };
    this.desk.live.shape(this.shaped(clean));
  }

  private fade(live: LiveInk, matrix: Matrix) {
    cancelAnimationFrame(this.fading);
    const LAST = 900;
    const now = performance.now();
    this.trail = this.trail.filter((p) => now - p.at < LAST);
    live.trail(matrix, this.trail.map((p) => ({ x: p.x, y: p.y, left: 1 - (now - p.at) / LAST })), 5 / (scaleOf(matrix) / (this.desk?.ratio ?? devicePixelRatio)));
    if (this.trail.length) this.fading = requestAnimationFrame(() => this.fade(live, matrix));
  }
}
