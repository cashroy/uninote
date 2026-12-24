import { fromBase64, Reader, readSmall, toBase64, Writer, writeSmall } from './bits';
import { type Colour, type Element, type ElementId, type Layer, type NewElement, type Samples, SHAPES, STRIDE, type Stroke, type Style, TOOLS, UPRIGHT } from './types';

/**
 * How ink is packed. The README explains the choices.
 *
 *   part     = version byte, then entries
 *   entry    = kind byte, length, contents
 *
 * The length lets an older app skip a kind it does not know. Never change what a kind means:
 * add another kind, or raise VERSION for something older apps could not skip.
 */
const VERSION = 1;
const STROKE = 1;
const TAPE = 2;
const TEXT = 3;
const PICTURE = 4;
const LINK = 5;
const REMOVE = 16;

/** Steps to a point. A thirty-second is about a hundredth of a millimetre. */
export const GRID = 32;
const PRESSURE = 63;
const TILT = 31 / UPRIGHT;
const TURN = 32 / (2 * Math.PI);
/** Milliseconds to a step of time between samples. */
const TICK = 4;
/** Times of elements are kept to a hundredth of a second. */
const MOMENT = 10;
const WIDTH = 20;

export interface Part {
  add: Element[];
  remove: ElementId[];
}
export interface Unpacked extends Part {
  /** Entries this version of the app does not fully understand. The part they are in must be left as it is. */
  unknown: number;
}

const splitId = (id: ElementId): [chunk: string, n: number] => {
  const at = id.lastIndexOf(':');
  return [id.slice(0, at), Number(id.slice(at + 1))];
};
export const makeId = (chunk: string, n: number): ElementId => `${chunk}:${n}`;

const colourBytes = (c: Colour) => {
  const n = parseInt(c.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
const writeColour = (w: Writer, c: Colour) => colourBytes(c).forEach((b) => w.byte(b));
const readColour = (r: Reader): Colour => `#${[r.byte(), r.byte(), r.byte()].map((b) => b.toString(16).padStart(2, '0')).join('')}`;
const writeText = (w: Writer, text: string) => {
  const bytes = new TextEncoder().encode(text);
  w.varint(bytes.length);
  w.raw(bytes);
};
const readText = (r: Reader) => new TextDecoder().decode(r.raw(r.varint()));
const place = (w: Writer, ...values: number[]) => values.forEach((v) => w.signed(Math.round(v * GRID)));

const FIELDS = 6;
/** Samples as whole steps, the way they are stored. */
function toSteps(points: Samples): Int32Array {
  const n = points.length / STRIDE;
  const out = new Int32Array(n * FIELDS);
  for (let i = 0; i < n; i++) {
    const at = i * STRIDE;
    out[at] = Math.round(points[at]! * GRID);
    out[at + 1] = Math.round(points[at + 1]! * GRID);
    out[at + 2] = Math.round(points[at + 2]! * PRESSURE);
    out[at + 3] = Math.round(points[at + 3]! * TILT);
    out[at + 4] = Math.round(points[at + 4]! * TURN) & 31;
    out[at + 5] = Math.round((points[at + 5]! - points[5]!) / TICK);
  }
  return out;
}

/** Where the next sample would be if the pencil kept its speed. Both sides must do the same sums. */
function guess(s: Int32Array, i: number, field: number): number {
  const at = i * FIELDS;
  const last = s[at - FIELDS + field]!;
  if (i < 2) return last;
  const before = s[at - 2 * FIELDS + field]!;
  const was = s[at - FIELDS + 5]! - s[at - 2 * FIELDS + 5]!;
  const is = s[at + 5]! - s[at - FIELDS + 5]!;
  const ratio = was > 0 ? Math.min(2, is / was) : 1;
  return last + Math.round((last - before) * ratio * 0.75);
}

interface State {
  n: number;
  at: number;
  x: number;
  y: number;
  style: Style | null;
}
const start = (startedAt: number): State => ({ n: -1, at: Math.round(startedAt / MOMENT), x: 0, y: 0, style: null });

function writeStroke(w: Writer, s: Stroke, state: State) {
  const same = state.style && state.style.tool === s.style.tool && state.style.colour === s.style.colour && state.style.width === s.style.width;
  w.byte(SHAPES.indexOf(s.shape) | (same ? 128 : 0));
  if (!same) {
    w.byte(TOOLS.indexOf(s.style.tool));
    writeColour(w, s.style.colour);
    w.varint(Math.round(s.style.width * WIDTH));
    state.style = s.style;
  }
  const steps = toSteps(s.points);
  const n = steps.length / FIELDS;
  w.varint(n);
  w.signed(steps[0]! - state.x);
  w.signed(steps[1]! - state.y);
  const column = (value: (i: number) => number, from = 1) =>
    writeSmall(w, Array.from({ length: n - from }, (_, k) => value(k + from)));
  if (n > 1) {
    column((i) => steps[i * FIELDS + 5]! - steps[(i - 1) * FIELDS + 5]!);
    column((i) => steps[i * FIELDS]! - guess(steps, i, 0));
    column((i) => steps[i * FIELDS + 1]! - guess(steps, i, 1));
  }
  const step = (field: number, first: number) => (i: number) => steps[i * FIELDS + field]! - (i ? steps[(i - 1) * FIELDS + field]! : first);
  column(step(2, 32), 0);
  column(step(3, 31), 0);
  // The short way round the circle.
  column((i) => ((step(4, 0)(i) + 48) % 32) - 16, 0);
  state.x = steps[(n - 1) * FIELDS]!;
  state.y = steps[(n - 1) * FIELDS + 1]!;
}

function readStroke(r: Reader, state: State, known: (ok: boolean) => void): Pick<Stroke, 'style' | 'shape' | 'points'> {
  const flags = r.byte();
  known((flags & 127) < SHAPES.length);
  if (!(flags & 128)) {
    const pen = r.byte();
    known(pen < TOOLS.length);
    const tool = TOOLS[pen] ?? 'pen';
    state.style = { tool, colour: readColour(r), width: r.varint() / WIDTH };
  }
  const n = r.varint();
  if (n < 1 || n > 1_000_000) throw new RangeError('Damaged stroke');
  const s = new Int32Array(n * FIELDS);
  s[0] = state.x + r.signed();
  s[1] = state.y + r.signed();
  if (n > 1) {
    const t = readSmall(r, n - 1);
    const x = readSmall(r, n - 1);
    const y = readSmall(r, n - 1);
    for (let i = 1; i < n; i++) {
      const at = i * FIELDS;
      s[at + 5] = s[at - 1]! + t[i - 1]!;
      s[at] = guess(s, i, 0) + x[i - 1]!;
      s[at + 1] = guess(s, i, 1) + y[i - 1]!;
    }
  }
  const p = readSmall(r, n);
  const a = readSmall(r, n);
  const z = readSmall(r, n);
  let [press, lean, turn] = [32, 31, 0];
  const points = new Float32Array(n * STRIDE);
  for (let i = 0; i < n; i++) {
    const at = i * STRIDE;
    points[at] = s[at]! / GRID;
    points[at + 1] = s[at + 1]! / GRID;
    points[at + 2] = (press += p[i]!) / PRESSURE;
    points[at + 3] = (lean += a[i]!) / TILT;
    points[at + 4] = (turn = (turn + z[i]!) & 31) / TURN;
    points[at + 5] = s[at + 5]! * TICK;
  }
  state.x = s[(n - 1) * FIELDS]!;
  state.y = s[(n - 1) * FIELDS + 1]!;
  return { style: state.style ?? { tool: 'pen', colour: '#0b0b0b', width: 1.5 }, shape: SHAPES[flags & 7] ?? 'free', points };
}

const KIND = { stroke: STROKE, tape: TAPE, text: TEXT, image: PICTURE, link: LINK } as const;

/** `chunk` and `startedAt` belong to the chunk this part goes in. Every added element's id must be in that chunk. */
export function packPart(part: Part, chunk: string, startedAt: number): string {
  const out = new Writer();
  out.byte(VERSION);
  const entry = (kind: number, fill: (w: Writer) => void) => {
    const w = new Writer();
    fill(w);
    const bytes = w.done();
    out.byte(kind);
    out.varint(bytes.length);
    out.raw(bytes);
  };

  const gone = new Map<string, number[]>();
  for (const id of part.remove) {
    const [c, n] = splitId(id);
    gone.set(c, [...(gone.get(c) ?? []), n]);
  }
  for (const [c, list] of gone) {
    entry(REMOVE, (w) => {
      writeText(w, c === chunk ? '' : c);
      list.sort((a, b) => a - b);
      let last = 0;
      for (let i = 0; i < list.length; ) {
        let run = 1;
        while (list[i + run] === list[i]! + run) run++;
        w.varint(list[i]! - last);
        w.varint(run);
        last = list[i]! + run;
        i += run;
      }
    });
  }

  const state = start(startedAt);
  for (const e of part.add) {
    const [c, n] = splitId(e.id);
    if (c !== chunk) throw new Error('An element was packed into the wrong chunk');
    entry(KIND[e.kind], (w) => {
      const at = Math.round(e.at / MOMENT);
      w.signed(n - state.n - 1);
      w.signed(at - state.at);
      w.byte(e.layer);
      state.n = n;
      state.at = at;
      switch (e.kind) {
        case 'stroke':
          return writeStroke(w, e, state);
        case 'tape':
          writeColour(w, e.colour);
          return place(w, e.x1, e.y1, e.x2, e.y2, e.width);
        case 'text':
          writeColour(w, e.colour);
          place(w, e.x, e.y, e.width, e.size);
          return writeText(w, e.text);
        case 'image':
          place(w, e.x, e.y, e.width, e.height);
          return writeText(w, e.file);
        case 'link':
          place(w, e.x, e.y, e.width);
          writeText(w, e.to);
          return writeText(w, e.label);
      }
    });
  }
  return toBase64(out.done());
}

export class NewerInkError extends Error {
  constructor() {
    super('This writing was made by a newer version of UniNote');
    this.name = 'NewerInkError';
  }
}

export function unpackPart(data: string, chunk: string, startedAt: number): Unpacked {
  const out: Unpacked = { add: [], remove: [], unknown: 0 };
  if (!data) return out;
  const all = new Reader(fromBase64(data));
  if (all.byte() !== VERSION) throw new NewerInkError();
  const state = start(startedAt);
  // Something added to the end of an entry, or a tool or shape we do not have, can be shown nearly
  // right but not written back.
  const known = (ok: boolean) => void (out.unknown += ok ? 0 : 1);
  while (!all.ended) {
    const kind = all.byte();
    const r = new Reader(all.raw(all.varint()));
    if (kind === REMOVE) {
      const c = readText(r) || chunk;
      for (let last = 0; !r.ended; ) {
        const from = last + r.varint();
        last = from + r.varint();
        for (let n = from; n < last; n++) out.remove.push(makeId(c, n));
      }
      continue;
    }
    if (kind < STROKE || kind > LINK) {
      out.unknown++;
      continue;
    }
    state.n += r.signed() + 1;
    state.at += r.signed();
    const layer = r.byte();
    const base = { id: makeId(chunk, state.n), at: state.at * MOMENT, layer: (layer & 1) as Layer };
    const spot = () => r.signed() / GRID;
    if (kind === STROKE) out.add.push({ ...base, kind: 'stroke', ...readStroke(r, state, known) });
    else if (kind === TAPE) out.add.push({ ...base, kind: 'tape', colour: readColour(r), x1: spot(), y1: spot(), x2: spot(), y2: spot(), width: spot() });
    else if (kind === TEXT) out.add.push({ ...base, kind: 'text', colour: readColour(r), x: spot(), y: spot(), width: spot(), size: spot(), text: readText(r) });
    else if (kind === PICTURE) out.add.push({ ...base, kind: 'image', x: spot(), y: spot(), width: spot(), height: spot(), file: readText(r) });
    else out.add.push({ ...base, kind: 'link', x: spot(), y: spot(), width: spot(), to: readText(r), label: readText(r) });
    known(r.ended && layer < 2);
  }
  return out;
}

const snap = (v: number) => Math.round(v * GRID) / GRID;
/** The element as it will be after saving, so that what is on screen is what is kept. */
export function settle<E extends NewElement>(e: E): E {
  const out: NewElement = { ...e, at: Math.round(e.at / MOMENT) * MOMENT };
  if (out.kind === 'stroke') {
    out.points = settlePoints(out.points);
    out.style = { ...out.style, width: Math.round(out.style.width * WIDTH) / WIDTH };
  } else if (out.kind === 'tape') {
    Object.assign(out, { x1: snap(out.x1), y1: snap(out.y1), x2: snap(out.x2), y2: snap(out.y2), width: snap(out.width) });
  } else {
    Object.assign(out, { x: snap(out.x), y: snap(out.y), width: snap(out.width) });
    if (out.kind === 'text') out.size = snap(out.size);
    if (out.kind === 'image') out.height = snap(out.height);
  }
  return out as E;
}

function settlePoints(points: Samples): Samples {
  const s = toSteps(points);
  const out = new Float32Array(points.length);
  for (let at = 0; at < out.length; at += STRIDE) {
    out[at] = s[at]! / GRID;
    out[at + 1] = s[at + 1]! / GRID;
    out[at + 2] = s[at + 2]! / PRESSURE;
    out[at + 3] = s[at + 3]! / TILT;
    out[at + 4] = s[at + 4]! / TURN;
    out[at + 5] = s[at + 5]! * TICK;
  }
  return out;
}

const XY = 0.1;
const PRESS = 0.07;
const LEAN = 0.15;
const TIME = 30;

/**
 * Leaves out samples that a straight line between their neighbours already gives, to within a tenth
 * of a point (0.035 mm). The pencil reports far more than the hand does.
 */
export function thin(points: Samples): Samples {
  const n = points.length / STRIDE;
  if (n < 3) return points;
  const keep = new Uint8Array(n);
  keep[0] = keep[n - 1] = 1;
  const stack: [number, number][] = [[0, n - 1]];
  for (let next = stack.pop(); next; next = stack.pop()) {
    const [a, b] = next;
    const A = a * STRIDE;
    const B = b * STRIDE;
    const dx = points[B]! - points[A]!;
    const dy = points[B + 1]! - points[A + 1]!;
    const length2 = dx * dx + dy * dy;
    let worst = 1;
    let at = -1;
    for (let i = a + 1; i < b; i++) {
      const P = i * STRIDE;
      const px = points[P]! - points[A]!;
      const py = points[P + 1]! - points[A + 1]!;
      const f = length2 ? Math.min(1, Math.max(0, (px * dx + py * dy) / length2)) : (i - a) / (b - a);
      const between = (field: number) => Math.abs(points[P + field]! - points[A + field]! - f * (points[B + field]! - points[A + field]!));
      const off = Math.max(Math.hypot(px - f * dx, py - f * dy) / XY, between(2) / PRESS, between(3) / LEAN, between(5) / TIME);
      if (off > worst) [worst, at] = [off, i];
    }
    if (at < 0) continue;
    keep[at] = 1;
    stack.push([a, at], [at, b]);
  }
  const out = new Float32Array(keep.reduce((s, k) => s + k, 0) * STRIDE);
  for (let i = 0, to = 0; i < n; i++) if (keep[i]) out.set(points.subarray(i * STRIDE, (i + 1) * STRIDE), STRIDE * to++);
  return out;
}
