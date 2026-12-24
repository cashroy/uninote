import { UPRIGHT } from './types';

/** One reading, in the coordinates of the window. */
export interface Reading {
  x: number;
  y: number;
  pressure: number;
  altitude: number;
  azimuth: number;
  time: number;
}

/** The parts of a PointerEvent we read. Tests replay recordings through this. */
export interface PointerLike {
  type: string;
  pointerId: number;
  pointerType: string;
  clientX: number;
  clientY: number;
  pressure: number;
  timeStamp: number;
  buttons: number;
  button?: number;
  width?: number;
  height?: number;
  tiltX?: number;
  tiltY?: number;
  altitudeAngle?: number | undefined;
  azimuthAngle?: number | undefined;
  getCoalescedEvents?: () => PointerLike[];
  getPredictedEvents?: () => PointerLike[];
}

export interface InputHandler {
  /** The pencil, mouse or drawing finger came down. */
  down(at: Reading, how: { eraser: boolean; by: 'pen' | 'mouse' | 'touch' }): void;
  move(points: Reading[], guessed: Reading[]): void;
  /** `cut` when the system took the pencil away partway. What was drawn is still wanted. */
  up(cut: boolean): void;
  /** That was not drawing after all: a second finger came down to zoom. */
  abort(): void;
  /** Fingers moved the page by (dx, dy) and zoomed by `scale` about (x, y). */
  view(dx: number, dy: number, scale: number, x: number, y: number): void;
  viewEnd(speed: { x: number; y: number }): void;
  /** That was a palm, so put the page back where it was before it touched. */
  viewCancel(): void;
  tap(fingers: number, x: number, y: number): void;
}

export interface InputOptions {
  fingerDraws: boolean;
}

/** Wider than any fingertip. */
const PALM = 46;
/** A hand often lands or lifts just after the pencil does. */
const AFTER_PEN = 250;
/** Moves still on their way when the pencil lifted. */
const STRAY = 60;
const SLOP = 9;
const TAP = 320;

interface Finger {
  id: number;
  x: number;
  y: number;
  startX: number;
  startY: number;
  at: number;
}

export function reading(e: PointerLike): Reading {
  let altitude = e.altitudeAngle;
  let azimuth = e.azimuthAngle;
  if (altitude === undefined || azimuth === undefined) {
    const [tx, ty] = [Math.tan(((e.tiltX ?? 0) * Math.PI) / 180), Math.tan(((e.tiltY ?? 0) * Math.PI) / 180)];
    altitude = UPRIGHT - Math.atan(Math.hypot(tx, ty));
    azimuth = tx || ty ? Math.atan2(ty, tx) : 0;
  }
  // A mouse reports 0.5. Some pens report 0 for the first contact, which is not "no ink".
  const pressure = e.pointerType === 'touch' ? 0.5 : e.pressure || (e.pointerType === 'pen' ? 0.1 : 0.5);
  return { x: e.clientX, y: e.clientY, pressure, altitude, azimuth: (azimuth + 2 * Math.PI) % (2 * Math.PI), time: e.timeStamp };
}

/**
 * The points between two events, in the order they happened. Safari has been reported to give these
 * out of order, to repeat points already sent, and to label them with another pointer's id.
 */
export function between(e: PointerLike, after: number): Reading[] {
  const inner = e.getCoalescedEvents?.() ?? [];
  const list = inner.length ? inner : [e];
  // Points from when the pencil was only hovering are not ink.
  const touching = list.filter((c) => e.pointerType !== 'pen' || !(e.buttons & 1) || (c.buttons & 1) === 1 || c.pressure > 0);
  const readings = touching.map((c) => reading({ ...pick(c), pointerType: e.pointerType })).map((r, i) => [r, i] as const);
  readings.sort(([a, i], [b, k]) => a.time - b.time || i - k);
  const out = readings.map(([r]) => r).filter((r) => r.time >= after);
  const last = out.at(-1);
  // The event itself is the newest truth. Make sure the line reaches it.
  if (!last || Math.hypot(last.x - e.clientX, last.y - e.clientY) > 0.5) {
    const own = reading(e);
    if (own.time >= after) out.push(own);
  }
  return out.filter((r, i) => i === 0 || r.x !== out[i - 1]!.x || r.y !== out[i - 1]!.y || r.pressure !== out[i - 1]!.pressure);
}
// Events keep these on their prototype, so spreading one gives nothing.
const pick = (e: PointerLike): PointerLike => ({
  type: e.type, pointerId: e.pointerId, pointerType: e.pointerType, clientX: e.clientX, clientY: e.clientY, pressure: e.pressure,
  timeStamp: e.timeStamp, buttons: e.buttons, tiltX: e.tiltX ?? 0, tiltY: e.tiltY ?? 0, altitudeAngle: e.altitudeAngle, azimuthAngle: e.azimuthAngle,
});

/**
 * Decides what each touch means. The pencil always writes. Fingers move the page, unless finger
 * drawing is on. While the pencil is down, and just after, every touch is a resting hand.
 */
export class Input {
  options: InputOptions;
  private readonly to: InputHandler;
  private drawing: { id: number; by: 'pen' | 'mouse' | 'touch'; last: number } | null = null;
  private readonly fingers = new Map<number, Finger>();
  private readonly ignored = new Set<number>();
  private penUpAt = -Infinity;
  private penUpId = -1;
  private moving = false;
  private most = 0;
  private startedAt = 0;
  private speed = { x: 0, y: 0, at: 0 };
  /** Counts for the test page and for tests. */
  readonly seen = { palms: 0, cut: 0, pen: false };

  constructor(to: InputHandler, options: InputOptions) {
    this.to = to;
    this.options = options;
  }

  get busy() {
    return this.drawing !== null;
  }

  handle(e: PointerLike) {
    if (e.type === 'pointerdown') this.down(e);
    else if (e.type === 'pointermove') this.move(e);
    else if (e.type === 'pointerup' || e.type === 'pointercancel') this.up(e, e.type === 'pointercancel');
  }

  private down(e: PointerLike) {
    if (e.pointerType === 'touch') return this.fingerDown(e);
    if (e.pointerType === 'mouse' && e.button && e.button !== 5) return;
    if (this.drawing) {
      // The end of the last stroke never arrived. Keep that stroke, and start this one.
      if (this.drawing.by === 'touch') this.to.abort();
      else this.to.up(true);
      this.drawing = null;
    }
    if (e.pointerType === 'pen') {
      this.seen.pen = true;
      this.fingersArePalm(e.timeStamp);
    }
    this.start(e, e.pointerType === 'pen' ? 'pen' : 'mouse');
  }

  private start(e: PointerLike, by: 'pen' | 'mouse' | 'touch') {
    // A stroke that starts with a move brings the points on the way to it as well.
    const [at, ...rest] = e.type === 'pointermove' ? between(e, e.pointerId === this.penUpId ? this.penUpAt : -Infinity) : [reading(e)];
    if (!at) return;
    this.drawing = { id: e.pointerId, by, last: (rest.at(-1) ?? at).time };
    this.to.down(at, { eraser: by === 'pen' && (e.button === 5 || (e.buttons & 32) > 0), by });
    if (rest.length) this.to.move(rest, []);
  }

  private fingersArePalm(now: number) {
    if (!this.fingers.size) return;
    this.seen.palms += this.fingers.size;
    if (this.moving && now - this.startedAt < 700) this.to.viewCancel();
    for (const id of this.fingers.keys()) this.ignored.add(id);
    this.fingers.clear();
    this.moving = false;
  }

  private move(e: PointerLike) {
    const d = this.drawing;
    if (d && e.pointerId === d.id) {
      // Lifted outside the window, where nobody told us.
      if (d.by !== 'touch' && e.buttons === 0) return this.finish(e.timeStamp, d.id, true);
      const points = between(e, d.last);
      if (!points.length) return;
      d.last = points.at(-1)!.time;
      const guessed = (e.getPredictedEvents?.() ?? []).map((p) => reading({ ...pick(p), pointerType: e.pointerType })).filter((r) => r.time >= d.last);
      this.to.move(points, guessed);
      return;
    }
    if (e.pointerType === 'pen' && e.buttons & 1) {
      // The start of this stroke never arrived. Better a stroke short of its first point than none.
      if (e.pointerId === this.penUpId && e.timeStamp - this.penUpAt <= STRAY) return;
      this.down(e);
      return;
    }
    const f = this.fingers.get(e.pointerId);
    if (!f) return;
    if (Math.max(e.width ?? 0, e.height ?? 0) > PALM) {
      this.fingersArePalm(e.timeStamp);
      return;
    }
    this.fingerMove(f, e);
  }

  private up(e: PointerLike, cancelled: boolean) {
    this.ignored.delete(e.pointerId);
    const d = this.drawing;
    if (d && e.pointerId === d.id) {
      if (!cancelled || d.by !== 'touch') return this.finish(e.timeStamp, e.pointerId, cancelled);
      // The system took the finger for something else, so it was not drawing.
      this.drawing = null;
      return this.to.abort();
    }
    const f = this.fingers.get(e.pointerId);
    if (!f) return;
    this.fingers.delete(e.pointerId);
    if (this.fingers.size) return;
    if (this.moving) {
      const still = e.timeStamp - this.speed.at > 80;
      this.to.viewEnd(still ? { x: 0, y: 0 } : { x: this.speed.x, y: this.speed.y });
    } else if (!cancelled && e.timeStamp - this.startedAt < TAP) this.to.tap(this.most, f.x, f.y);
    this.moving = false;
  }

  private finish(at: number, id: number, cut: boolean) {
    const by = this.drawing!.by;
    this.drawing = null;
    if (cut) this.seen.cut++;
    if (by === 'pen') [this.penUpAt, this.penUpId] = [at, id];
    this.to.up(cut);
  }

  private fingerDown(e: PointerLike) {
    const resting = this.drawing?.by === 'pen' || e.timeStamp - this.penUpAt < AFTER_PEN || Math.max(e.width ?? 0, e.height ?? 0) > PALM;
    if (resting) {
      this.seen.palms++;
      this.ignored.add(e.pointerId);
      return;
    }
    const finger = { id: e.pointerId, x: e.clientX, y: e.clientY, startX: e.clientX, startY: e.clientY, at: e.timeStamp };
    if (this.drawing?.by === 'touch') {
      // The first finger was not drawing: this is a pinch.
      const first = this.drawing.id;
      this.drawing = null;
      this.to.abort();
      this.fingers.set(first, { ...finger, id: first, ...this.firstTouch });
      this.startedAt = e.timeStamp;
      this.most = 1;
    } else if (this.options.fingerDraws && !this.fingers.size && this.ignored.size === 0) {
      this.firstTouch = { x: e.clientX, y: e.clientY, startX: e.clientX, startY: e.clientY };
      return this.start(e, 'touch');
    }
    if (!this.fingers.size) {
      this.startedAt = e.timeStamp;
      this.most = 0;
      this.moving = false;
    }
    this.fingers.set(e.pointerId, finger);
    this.most = Math.max(this.most, this.fingers.size);
  }
  private firstTouch = { x: 0, y: 0, startX: 0, startY: 0 };

  private fingerMove(f: Finger, e: PointerLike) {
    const before = this.pinch();
    const [dx, dy] = [e.clientX - f.x, e.clientY - f.y];
    f.x = e.clientX;
    f.y = e.clientY;
    if (!this.moving) {
      if (Math.hypot(f.x - f.startX, f.y - f.startY) < SLOP) {
        // Not a move yet. Keep the start, so the page does not jump when it becomes one.
        return;
      }
      this.moving = true;
      this.speed = { x: 0, y: 0, at: e.timeStamp };
      return;
    }
    const after = this.pinch();
    const [mx, my] = [after.x - before.x, after.y - before.y];
    const scale = before.gap > 20 && after.gap > 20 ? after.gap / before.gap : 1;
    this.to.view(mx, my, scale, after.x, after.y);
    const dt = Math.max(1, e.timeStamp - this.speed.at);
    if (this.fingers.size === 1 && dt < 100) {
      const k = Math.min(1, dt / 40);
      this.speed.x += (dx / dt - this.speed.x) * k;
      this.speed.y += (dy / dt - this.speed.y) * k;
    } else if (this.fingers.size > 1) this.speed.x = this.speed.y = 0;
    this.speed.at = e.timeStamp;
  }

  /** The middle of the fingers, and how far apart the first two are. */
  private pinch() {
    const all = [...this.fingers.values()];
    const [a, b] = all;
    return {
      x: all.reduce((s, f) => s + f.x, 0) / all.length,
      y: all.reduce((s, f) => s + f.y, 0) / all.length,
      gap: a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0,
    };
  }
}

/** Listen on an element, and stop Safari from scrolling, selecting or zooming there. Returns a way to stop. */
export function listen(el: HTMLElement, input: Input): () => void {
  const stop = new AbortController();
  const { signal } = stop;
  el.style.touchAction = 'none';
  el.style.setProperty('-webkit-user-select', 'none');
  el.style.setProperty('user-select', 'none');
  el.style.setProperty('-webkit-touch-callout', 'none');
  for (const type of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel'] as const) {
    el.addEventListener(type, (e) => {
      if (type === 'pointerdown') {
        // Moves that leave the element still belong to this stroke.
        try {
          el.setPointerCapture(e.pointerId);
        } catch {
          // The pointer has already gone.
        }
        // Keeps the keyboard focus on the page, and stops a text selection from starting.
        if (e.pointerType !== 'touch') e.preventDefault();
      }
      input.handle(e as unknown as PointerLike);
    }, { signal });
  }
  stopScribble(el, signal);
  for (const type of ['contextmenu', 'selectstart', 'gesturestart', 'dragstart']) el.addEventListener(type, (e) => e.preventDefault(), { signal });
  return () => stop.abort();
}

/**
 * Scribble can take quick strokes before the page hears of them. Developers found on real iPads that
 * cancelling the pencil's touches, before anything else sees them, brings the strokes back. Pointer
 * events still arrive. Fingers are left alone, and so are text boxes, where Scribble is welcome.
 */
export function stopScribble(el: HTMLElement, signal: AbortSignal) {
  for (const type of ['touchstart', 'touchmove'] as const) {
    el.addEventListener(type, (e) => {
      const pencil = [...e.changedTouches].some((t) => (t as Touch & { touchType?: string }).touchType === 'stylus');
      const typing = (e.target as Element | null)?.closest?.('input, textarea, [contenteditable]');
      if (pencil && !typing && e.cancelable) e.preventDefault();
    }, { signal, passive: false, capture: true });
  }
}
