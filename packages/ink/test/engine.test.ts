import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { look, outline } from '../src/brush';
import { eraseAlong } from '../src/erase';
import { PageDoc } from '../src/doc';
import { transformed } from '../src/geometry';
import { DEFAULT_OPTIONS, Hand, type HandEvents, type HandOptions } from '../src/hand';
import { between, Input, type InputHandler, type PointerLike, type Reading } from '../src/input';
import type { LiveInk } from '../src/live';
import { strokesForReading, tapeCards, writtenAt } from '../src/overlay';
import { toPdf } from '../src/pdf';
import { dice, penStroke, writePages } from '../src/sample';
import { isScratch, recognise, toSamples } from '../src/shapes';
import { type NewElement, type Point, STRIDE, type Stroke } from '../src/types';

type Path = readonly (readonly [number, number])[];
const drawn = (path: Path, seed = 1) => penStroke(path, dice(seed), 400);
/** Straight runs between corners, the way a hand draws a box, with a wobble. */
const walk = (corners: Path, seed = 1, shake = 1): Float32Array => {
  const random = dice(seed);
  const out: Point[] = [];
  for (let i = 1; i < corners.length; i++) {
    const [a, b] = [corners[i - 1]!, corners[i]!];
    for (let k = 0; k < 25; k++) out.push({ x: a[0] + ((b[0] - a[0]) * k) / 25 + (random() - 0.5) * shake, y: a[1] + ((b[1] - a[1]) * k) / 25 + (random() - 0.5) * shake });
  }
  const [x, y] = corners.at(-1)!;
  return toSamples([...out, { x, y }]);
};
const ring = (cx: number, cy: number, a: number, b: number, turns = 1.02): Path =>
  Array.from({ length: 30 }, (_, i) => [cx + a * Math.cos((i / 29) * turns * 2 * Math.PI), cy + b * Math.sin((i / 29) * turns * 2 * Math.PI)] as const);

describe('clean shapes', () => {
  it.each([
    ['line', walk([[10, 10], [200, 14]], 1, 2)],
    ['line', walk([[10, 10], [90, 140]], 2, 2)],
    ['polygon', walk([[10, 10], [160, 14], [157, 98], [8, 102], [12, 14]], 3, 2)],
    ['polygon', walk([[80, 10], [150, 120], [12, 118], [78, 14]], 4, 2)],
    ['ellipse', drawn(ring(100, 100, 60, 58))],
    ['ellipse', drawn(ring(100, 100, 90, 40))],
    ['arrow', walk([[10, 50], [160, 52], [138, 36], [160, 52], [140, 68]], 5, 1)],
  ] as const)('finds a %s', (shape, points) => {
    expect(recognise(points)?.shape).toBe(shape);
  });
  it('keeps the right number of corners', () => {
    expect(recognise(walk([[80, 10], [150, 120], [12, 118], [78, 14]], 4, 2))!.points.length).toBe(3 * STRIDE);
    expect(recognise(walk([[10, 10], [160, 14], [157, 98], [8, 102], [12, 14]], 3, 2))!.points.length).toBe(4 * STRIDE);
  });
  it('makes a nearly level line level, and a nearly round ring round', () => {
    const line = recognise(walk([[10, 10], [200, 16]], 1, 1))!.points;
    expect(line[STRIDE + 1]).toBeCloseTo(line[1]!, 3);
    const [cx, , , , , , ax] = recognise(drawn(ring(100, 100, 60, 57)))!.points;
    const by = recognise(drawn(ring(100, 100, 60, 57)))!.points;
    expect(ax! - cx!).toBeCloseTo(by[2 * STRIDE + 1]! - by[1]!, 1);
  });
  it('leaves handwriting alone', () => {
    const words = writePages({ words: 60 }).flat() as Omit<Stroke, 'id'>[];
    expect(words.filter((s) => isScratch(s.points)).length).toBe(0);
    expect(recognise(drawn([[0, 0], [40, 60], [80, 0], [120, 70], [160, 10], [200, 90]]))).toBeUndefined();
  });
  it('knows a scribble', () => {
    const zigzag: [number, number][] = Array.from({ length: 12 }, (_, i) => [i % 2 ? 90 : 10, 10 + i * 1.5]);
    expect(isScratch(walk(zigzag))).toBe(true);
    expect(isScratch(walk([[10, 10], [200, 14]]))).toBe(false);
  });
});

const line = (x1: number, y1: number, x2: number, y2: number, extra: Partial<Stroke> = {}): NewElement => ({
  kind: 'stroke', layer: 0, at: 1000, shape: 'free', style: { tool: 'pen', colour: '#0b0b0b', width: 2 }, points: walk([[x1, y1], [x2, y2]], 1, 0), ...extra,
});
const any = () => true;

describe('ink', () => {
  const style = { tool: 'pen' as const, colour: '#0b0b0b', width: 2 };
  it('keeps a sharp corner sharp, however far apart the readings are', () => {
    const c = outline(toSamples([{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 101, y: 1 }, { x: 100, y: 100 }]), style);
    const xs = Array.from({ length: c.length / 3 }, (_, i) => c[3 * i]!);
    expect(Math.max(...xs)).toBeLessThan(102.5);
  });
  it('draws every part the same way round, so that overlaps never cancel out', () => {
    const loops: Point[][] = [];
    look({ shape: 'free', style, points: walk([[0, 0], [80, 60], [160, 0]]) }).build({
      moveTo: (x, y) => void loops.push([{ x, y }]), lineTo: (x, y) => void loops.at(-1)!.push({ x, y }),
      bezierCurveTo: (_a, _b, _c, _d, x, y) => void loops.at(-1)!.push({ x, y }), closePath: () => undefined,
    });
    const area = (l: Point[]) => l.reduce((s, p, i) => s + p.x * l[(i + 1) % l.length]!.y - l[(i + 1) % l.length]!.x * p.y, 0);
    expect(new Set(loops.map((l) => Math.sign(area(l))))).toEqual(new Set([1]));
  });
});

describe('erasing', () => {
  it('takes whole strokes, cuts them, or takes only highlighter', () => {
    const doc = new PageDoc();
    const marker: NewElement = { ...(line(0, 50, 100, 50) as Stroke), style: { tool: 'highlighter', colour: '#ffe066', width: 14 } };
    doc.change([line(0, 50, 100, 50), marker]);
    eraseAlong(doc, { x: 50, y: 40 }, { x: 50, y: 60 }, 4, 'highlighter', any);
    expect(doc.all().map((e) => e.kind === 'stroke' && e.style.tool)).toEqual(['pen']);
    eraseAlong(doc, { x: 50, y: 40 }, { x: 50, y: 60 }, 4, 'touch', any);
    const pieces = doc.all() as Stroke[];
    expect(pieces).toHaveLength(2);
    const ends = pieces.flatMap((p) => [p.points[0]!, p.points[p.points.length - STRIDE]!]).sort((a, b) => a - b);
    expect(ends[1]).toBeGreaterThan(43);
    expect(ends[1]).toBeLessThan(46);
    expect(ends[2]).toBeGreaterThan(54);
    eraseAlong(doc, { x: 20, y: 40 }, { x: 20, y: 60 }, 4, 'stroke', any);
    expect(doc.size).toBe(1);
    for (let i = 0; i < 3; i++) doc.undo();
    expect(doc.size).toBe(2);
  });
  it('leaves what the eraser missed', () => {
    const doc = new PageDoc();
    doc.change([line(0, 50, 100, 50)]);
    expect(eraseAlong(doc, { x: 50, y: 60 }, { x: 80, y: 60 }, 4, 'stroke', any)).toBe(false);
  });
});

// ---- input ----

let clock = 0;
const event = (type: string, x: number, y: number, more: Partial<PointerLike> = {}): PointerLike => ({
  type: `pointer${type}`, pointerId: 1, pointerType: 'pen', clientX: x, clientY: y, pressure: 0.5, buttons: type === 'up' ? 0 : 1, timeStamp: (clock += 4), width: 1, height: 1, ...more,
});
const finger = (type: string, id: number, x: number, y: number, more: Partial<PointerLike> = {}) => event(type, x, y, { pointerId: id, pointerType: 'touch', width: 22, height: 22, ...more });
function recorder(options = { fingerDraws: false }) {
  const log: string[] = [];
  const strokes: Reading[][] = [];
  const views: number[][] = [];
  const to: InputHandler = {
    down: (r, { by, eraser }) => void (log.push(`down ${by}${eraser ? ' eraser' : ''}`), strokes.push([r])),
    move: (p) => void strokes.at(-1)!.push(...p),
    up: (cut) => void log.push(cut ? 'cut' : 'up'),
    abort: () => void (log.push('abort'), strokes.pop()),
    view: (...v) => void views.push(v),
    viewEnd: () => void log.push('view end'),
    viewCancel: () => void log.push('view back'),
    tap: (n) => void log.push(`tap ${n}`),
  };
  const input = new Input(to, options);
  return { input, log, strokes, views, play: (...events: PointerLike[]) => events.forEach((e) => input.handle(e)) };
}
beforeEach(() => void (clock = 1000));

describe('pencil input', () => {
  it('puts in-between points in order, ignoring repeats and wrong ids', () => {
    const inner = [event('move', 3, 0), event('move', 1, 0), event('move', 2, 0)];
    [inner[0]!.timeStamp, inner[1]!.timeStamp, inner[2]!.timeStamp] = [30, 10, 20];
    inner[1]!.pointerId = 99;
    const e = event('move', 4, 0, { timeStamp: 40, getCoalescedEvents: () => [...inner, inner[2]!] });
    expect(between(e, 0).map((r) => r.x)).toEqual([1, 2, 3, 4]);
    // Points from before the last one taken were already drawn.
    expect(between(e, 25).map((r) => r.x)).toEqual([3, 4]);
  });
  it('keeps points that share a time in the order they came', () => {
    const inner = [1, 2, 3].map((x) => event('move', x, 0, { timeStamp: 50 }));
    expect(between(event('move', 3, 0, { timeStamp: 50, getCoalescedEvents: () => inner }), 50).map((r) => r.x)).toEqual([1, 2, 3]);
  });
  it('writes through a resting hand, before, during and after', () => {
    const { log, strokes, play, input } = recorder();
    play(finger('down', 7, 300, 400), finger('move', 7, 312, 402), finger('move', 7, 314, 405), finger('move', 7, 318, 409));
    play(event('down', 10, 10), finger('move', 7, 350, 440), finger('down', 8, 320, 420), event('move', 20, 10), finger('up', 8, 320, 420), event('move', 30, 10), event('up', 30, 10));
    play(finger('down', 9, 300, 410), finger('up', 9, 300, 410), finger('up', 7, 350, 440));
    expect(log).toEqual(['view back', 'down pen', 'up']);
    expect(strokes[0]!.map((r) => r.x)).toEqual([10, 20, 30]);
    expect(input.seen.palms).toBe(3);
  });
  it('never treats a wide contact as a finger', () => {
    const { log, views, play } = recorder({ fingerDraws: true });
    play(finger('down', 5, 100, 100, { width: 70, height: 60 }), finger('move', 5, 200, 200), finger('up', 5, 200, 200));
    expect([log, views]).toEqual([[], []]);
  });
  it('keeps a stroke that the system cut off, and the next one', () => {
    const { log, strokes, play } = recorder();
    play(event('down', 1, 1), event('move', 5, 5), event('cancel', 0, 0), event('down', 20, 20), event('move', 25, 25), event('up', 25, 25));
    expect(log).toEqual(['down pen', 'cut', 'down pen', 'up']);
    expect(strokes.map((s) => s.length)).toEqual([2, 2]);
  });
  it('loses nothing when a lift is never reported', () => {
    const { log, strokes, play } = recorder();
    play(event('down', 1, 1), event('move', 5, 5), event('down', 20, 20, { pointerId: 2 }), event('move', 25, 25, { pointerId: 2 }), event('move', 60, 60, { pointerId: 2, buttons: 0 }));
    expect(log).toEqual(['down pen', 'cut', 'down pen', 'cut']);
    expect(strokes.map((s) => s.at(-1)!.x)).toEqual([5, 25]);
  });
  it('starts a stroke whose beginning never arrived, but not from a stray move after a lift', () => {
    const { log, strokes, play } = recorder();
    play(event('move', 5, 5), event('move', 9, 9), event('up', 9, 9), event('move', 10, 10), event('move', 12, 12, { buttons: 0 }));
    expect(log).toEqual(['down pen', 'up']);
    expect(strokes[0]!.map((r) => r.x)).toEqual([5, 9]);
    clock += 100;
    play(event('move', 40, 40), event('up', 40, 40));
    expect(log).toHaveLength(4);
  });
  it('drops a drawing finger that the system took away', () => {
    const { log, play } = recorder({ fingerDraws: true });
    play(finger('down', 1, 0, 0), finger('move', 1, 30, 0), finger('cancel', 1, 30, 0));
    expect(log).toEqual(['down touch', 'abort']);
  });
  it('scrolls with one finger, zooms with two, and taps to undo and redo', () => {
    const { log, views, play } = recorder();
    play(finger('down', 1, 100, 100), finger('move', 1, 100, 120), finger('move', 1, 100, 150), finger('up', 1, 100, 150));
    expect(views).toEqual([[0, 30, 1, 100, 150]]);
    play(finger('down', 1, 100, 100), finger('down', 2, 200, 100), finger('up', 1, 100, 100), finger('up', 2, 200, 100));
    play(...[1, 2, 3].map((i) => finger('down', i, i * 60, 100)), ...[1, 2, 3].map((i) => finger('up', i, i * 60, 100)));
    expect(log).toEqual(['view end', 'tap 2', 'tap 3']);
    views.length = 0;
    play(finger('down', 1, 100, 100), finger('down', 2, 200, 100), finger('move', 2, 215, 100), finger('move', 2, 300, 100));
    expect(views[0]![2]).toBeCloseTo(200 / 115, 3);
  });
  it('lets a finger draw when asked, until a second one comes to zoom', () => {
    const { log, strokes, play } = recorder({ fingerDraws: true });
    play(finger('down', 1, 0, 0), finger('move', 1, 30, 0), finger('up', 1, 30, 0));
    play(finger('down', 1, 0, 0), finger('move', 1, 2, 0), finger('down', 2, 100, 0), finger('move', 2, 140, 0), finger('move', 2, 150, 0), finger('up', 2, 150, 0), finger('up', 1, 2, 0));
    expect(log).toEqual(['down touch', 'up', 'down touch', 'abort', 'view end']);
    expect(strokes).toHaveLength(1);
  });
  it('keeps every stroke through a long run of quick writing where everything goes wrong at once', () => {
    for (let run = 0; run < 40; run++) {
      const random = dice(run);
      const { strokes, views, log, play } = recorder({ fingerDraws: run % 2 === 0 });
      const sent: number[][] = [];
      let palm = 20;
      play(event('down', 0, 0), event('up', 0, 0));
      for (let n = 1; n <= 60; n++) {
        // A new stroke well inside the time that a stray move is ignored for, or a little after it.
        clock += random() < 0.5 ? 20 : 90;
        const [lostDown, lostUp, cut, late] = [random() < 0.15, random() < 0.15, random() < 0.15, random() < 0.3];
        // Safari may use the same id again or a new one. A lost start straight after a lift can only be told apart by its id.
        const more = { pointerId: lostDown ? 100 + n : 1 };
        const xs = Array.from({ length: 4 + Math.floor(random() * 8) }, (_, i) => n * 1000 + i);
        sent.push(lostDown ? xs.slice(1) : xs);
        if (!lostDown) play(event('down', xs[0]!, 0, more));
        for (let i = 1; i < xs.length; i += 3) {
          const inner = xs.slice(i, i + 3).map((x) => event('move', x, 0, more));
          const last = inner.at(-1)!;
          const given = late ? [...inner].reverse() : inner;
          play({ ...last, getCoalescedEvents: () => given });
          if (random() < 0.3) play(finger('down', ++palm, 500, 500), finger('move', palm, 540, 540), finger('up', palm, 540, 540));
        }
        if (!lostUp) play(event(cut ? 'cancel' : 'up', cut ? 0 : xs.at(-1)!, 0, more));
      }
      expect(strokes.slice(1).map((s) => [...new Set(s.map((r) => r.x))])).toEqual(sent);
      // The hand never drew, scrolled or tapped.
      expect(views).toEqual([]);
      expect(log.some((l) => /touch|tap|view|abort/.test(l))).toBe(false);
    }
  });
  it('uses the other end of a pen as an eraser', () => {
    const { log, play } = recorder();
    play(event('down', 1, 1, { button: 5, buttons: 32 }), event('up', 1, 1));
    expect(log[0]).toBe('down pen eraser');
  });
});

// ---- the hand ----

const live = new Proxy({}, { get: () => () => undefined }) as unknown as LiveInk;
function hand(options: Partial<HandOptions> = {}) {
  const doc = new PageDoc();
  const seen = { done: 0, selected: null as string[] | null, tapes: [] as string[], refused: [] as string[], typed: [] as Point[] };
  const events: HandEvents = {
    done: () => void seen.done++, select: (ids) => void (seen.selected = ids), tape: (t) => void seen.tapes.push(t.id),
    refused: (why) => void seen.refused.push(why), type: (at) => void seen.typed.push(at),
  };
  const h = new Hand({ ...DEFAULT_OPTIONS, ...options }, events);
  const desk = { doc, live, matrix: [1, 0, 0, 1, 0, 0] as [number, number, number, number, number, number], toCanvas: (p: Point) => p, dark: false, ratio: 1 };
  const readings = (points: Float32Array): Reading[] => {
    const out = [];
    for (let i = 0; i < points.length; i += STRIDE) out.push({ x: points[i]!, y: points[i + 1]!, pressure: 0.5, altitude: 1, azimuth: 0, time: (i / STRIDE) * 4 });
    return out;
  };
  const press = (points: Float32Array, pace = 1) => {
    const all = readings(points).map((r) => ({ ...r, time: r.time * pace }));
    h.down(desk, all[0]!);
    for (let i = 1; i < all.length; i += 4) h.move(all.slice(i, i + 4));
  };
  return { doc, h, seen, press, draw: (points: Float32Array, pace = 1) => (press(points, pace), h.up()) };
}

describe('tools', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it('keep the stroke that was drawn', () => {
    const { doc, draw, seen } = hand();
    draw(drawn([[10, 10], [60, 40], [110, 10]]));
    const s = doc.all()[0] as Stroke;
    expect(s).toMatchObject({ kind: 'stroke', shape: 'free', style: { tool: 'pen' } });
    expect(s.points[0]).toBeCloseTo(10, 0);
    expect(seen.done).toBe(1);
  });
  it('straighten a shape only when held still', () => {
    const box = walk([[10, 10], [160, 14], [157, 98], [8, 102], [12, 14]], 3, 2);
    const quick = hand();
    quick.draw(box);
    expect((quick.doc.all()[0] as Stroke).shape).toBe('free');
    const { doc, press, h } = hand();
    press(box);
    vi.advanceTimersByTime(700);
    h.up();
    expect((doc.all()[0] as Stroke).shape).toBe('polygon');
  });
  it('pick up what was circled and held', () => {
    const { doc, press, h, seen } = hand();
    const [inside] = doc.change([line(80, 100, 120, 100), line(300, 100, 340, 100)]);
    press(drawn(ring(100, 100, 50, 30)));
    vi.advanceTimersByTime(700);
    h.up();
    expect(seen.selected).toEqual([inside!.id]);
    expect(doc.size).toBe(2);
  });
  it('rub out what is scribbled over, as one step', () => {
    const { doc, draw } = hand();
    doc.change([line(20, 15, 80, 15), line(20, 25, 80, 25), line(200, 15, 260, 15)]);
    draw(walk(Array.from({ length: 16 }, (_, i) => [15 + i * 4.5, i % 2 ? 34 : 6] as const)));
    expect(doc.size).toBe(1);
    doc.undo();
    expect(doc.size).toBe(3);
  });
  it('keep a quick letter that looks like a scribble', () => {
    const { doc, draw } = hand();
    doc.change([line(20, 15, 80, 15)]);
    draw(walk(Array.from({ length: 16 }, (_, i) => [15 + i * 4.5, i % 2 ? 34 : 6] as const)), 0.1);
    expect(doc.size).toBe(2);
  });
  it('keep a scribble over nothing, because it may be shading', () => {
    const { doc, draw } = hand();
    draw(walk(Array.from({ length: 16 }, (_, i) => [15 + i * 4.5, i % 2 ? 34 : 6] as const)));
    expect(doc.size).toBe(1);
  });
  it('lasso, tape, type and erase', () => {
    const { doc, h, draw, seen } = hand({ tool: { kind: 'tape', colour: '#d8a53a', width: 20 } });
    draw(walk([[10, 10], [100, 12]], 1, 0));
    const [tape] = doc.all();
    expect(tape).toMatchObject({ kind: 'tape', x1: 10, x2: 100, y2: 10 });
    h.options = { ...h.options, tool: { kind: 'write', style: { tool: 'pen', colour: '#000000', width: 1 } } };
    draw(toSamples([{ x: 50, y: 10 }]));
    expect(seen.tapes).toEqual([tape!.id]);
    expect(doc.size).toBe(1);
    h.options = { ...h.options, tool: { kind: 'lasso' } };
    draw(drawn(ring(55, 10, 80, 40)));
    expect(seen.selected).toEqual([tape!.id]);
    h.options = { ...h.options, tool: { kind: 'text' } };
    draw(toSamples([{ x: 200, y: 200 }]));
    expect(seen.typed).toEqual([{ x: 200, y: 200 }]);
    h.options = { ...h.options, tool: { kind: 'erase', mode: 'stroke', size: 20 } };
    draw(walk([[50, 0], [50, 30]], 1, 0));
    expect(doc.size).toBe(0);
  });
  it('say so rather than draw on a locked or hidden layer', () => {
    const { doc, draw, seen } = hand({ locked: [true, false] });
    draw(walk([[10, 10], [100, 12]]));
    expect([doc.size, seen.refused]).toEqual([0, ['locked']]);
  });
  it('leave no trace of a stroke that became a pinch', () => {
    const { doc, h, press } = hand({ tool: { kind: 'erase', mode: 'stroke', size: 20 } });
    doc.change([line(0, 10, 100, 10)]);
    press(walk([[50, 0], [50, 30]], 1, 0));
    expect(doc.size).toBe(0);
    h.abort();
    expect(doc.size).toBe(1);
  });
});

describe('for later milestones', () => {
  const doc = new PageDoc();
  doc.change(writePages({ words: 30 })[0]!);
  doc.change([{ kind: 'tape', layer: 0, at: 5, colour: '#d8a53a', x1: 100, y1: 96, x2: 200, y2: 96, width: 24 }]);
  it('strokes know when they were written, even after being moved', () => {
    const e = doc.all().at(-1)!;
    expect(writtenAt(doc, e.at)[0]!.id).toBe(e.id);
    expect(transformed(e, { dx: 5, dy: 5, scale: 2, fromX: 0, fromY: 0 }).at).toBe(e.at);
  });
  it('tape gives cards, and writing gives plain strokes to read', () => {
    expect(tapeCards(doc, { width: 595, height: 842 })).toMatchObject([{ area: { x: 0, width: 595 } }]);
    const [s] = strokesForReading(doc);
    expect(s!.x.length).toBe(s!.t.length);
    expect(s!.t[1]).toBeGreaterThan(s!.t[0]!);
  });
});

describe('PDF', () => {
  it('is a well-formed file with curves, text that can be searched, and pictures', async () => {
    const doc = new PageDoc();
    doc.change(writePages({ words: 40 })[0]!);
    doc.change([
      { kind: 'text', layer: 0, at: 1, x: 60, y: 300, width: 200, size: 16, colour: '#0b0b0b', text: 'Big (O) notation' },
      { kind: 'image', layer: 0, at: 2, x: 60, y: 400, width: 40, height: 40, file: 'f'.repeat(64) },
    ]);
    const page = { width: 595, height: 842, template: 'cornell' as const, colour: 'cream' as const, turned: 0 as const };
    const blob = await toPdf([{ page, elements: doc.all(), words: [{ text: 'recursion', box: { x: 60, y: 90, width: 80, height: 14 } }] }, { page: { ...page, turned: 90 }, elements: [] }], {
      title: 'Week 6: recursion', pictures: new Map([['f'.repeat(64), { width: 2, height: 1, rgba: Uint8Array.of(255, 0, 0, 255, 0, 0, 255, 90) }]]),
    });
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const text = Array.from(bytes, (b) => String.fromCharCode(b)).join('');
    const xref = Number(/startxref\n(\d+)/.exec(text)![1]);
    expect(text.slice(xref, xref + 4)).toBe('xref');
    const starts = [...text.slice(xref).matchAll(/^(\d{10}) 00000 n/gm)].map((m) => Number(m[1]));
    starts.forEach((at, i) => expect(text.slice(at, at + 10)).toContain(`${i + 1} 0 obj`));
    expect(text).toContain('/Count 2');
    expect(text).toContain('/SMask');
    const contents = await Promise.all([...text.matchAll(/<<\/Filter\/FlateDecode\/Length (\d+)>>\nstream\n/g)].map(async (m) => {
      const from = m.index + m[0].length;
      return new Response(new Blob([bytes.slice(from, from + Number(m[1]))]).stream().pipeThrough(new DecompressionStream('deflate'))).text();
    }));
    expect(contents[0]).toContain('<426967');
    expect(contents[0]).toContain('3 Tr');
    expect(contents[0]).not.toContain('NaN');
    expect((contents[0]!.match(/ c$/gm) ?? []).length).toBeGreaterThan(200);
    // A full page of writing should stay easy to email.
    expect(blob.size / 40).toBeLessThan(1700);
  });
});
