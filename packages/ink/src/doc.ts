import { type InkHeard, newId } from '@uninote/core';
import { type ChunkData, partKeys } from './chunks';
import { makeId, NewerInkError, packPart, type Part, settle, unpackPart } from './codec';
import { bounds, overlaps, union } from './geometry';
import type { Element, ElementId, NewElement, Rect } from './types';

/** Boxes of `CELL` points, so finding what is near a spot does not mean looking at the whole page. */
const CELL = 64;
/** A chunk stops growing here, so that adding to it stays quick. */
const MAX_PARTS = 64;
const MAX_CHARS = 32_000;

export interface DocChange {
  /** The part of the page to draw again, or null when nothing visible changed. */
  dirty: Rect | null;
  /** True when it came from another window or device. */
  remote: boolean;
}

/** One write to storage. The first for a chunk creates it. */
export interface Save {
  chunk: string;
  startedAt: number;
  key: `p${number}`;
  data: string;
  files: string[];
  /** Everything heard while this chunk was written, so far. */
  heard: InkHeard[];
  first: boolean;
}

export type Moment = Pick<InkHeard, 'recordingId' | 'segment' | 'seconds'>;
/** Where a recording is right now. */
export interface Hearing {
  recordingId: string;
  /** Which piece of it, and how many seconds into that. */
  segment: number;
  into: number;
  paused: boolean;
}
/** Clocks drift, and a recording can lose a moment. Beyond this many seconds a new stretch starts. */
const DRIFT = 0.4;

interface Step {
  added: ElementId[];
  removed: Element[];
}

/**
 * One page in memory. Holds what is on it, keeps an undo history for this sitting, and collects what
 * still has to be saved.
 *
 * Merging is a set of things added, minus a set of things removed. Both only grow, so the order in
 * which another device's writing arrives never matters. Undoing a removal adds a copy with a new id.
 */
export class PageDoc {
  private readonly elements = new Map<ElementId, Element>();
  private readonly boxes = new Map<ElementId, Rect>();
  private readonly cells = new Map<string, Set<ElementId>>();
  private readonly gone = new Set<ElementId>();
  private readonly read = new Map<string, string>();
  private readonly listeners = new Set<(change: DocChange) => void>();
  private undos: Step[] = [];
  private redos: Step[] = [];
  /** An element that came back has a new id. History from before then still knows the old one. */
  private readonly renamed = new Map<ElementId, ElementId>();
  private chunk: { id: string; startedAt: number; next: number; parts: number; chars: number; heard: InkHeard[] } | null = null;
  private readonly heard = new Map<string, readonly InkHeard[]>();
  /** Asked with everything new that is written, to tie it to a recording. */
  hearing: (() => Hearing | null) | null = null;
  private waiting: Part = { add: [], remove: [] };
  private sorted: Element[] | null = null;
  /** Writing here was made by a newer version of the app, so some of it cannot be shown. */
  newer = false;
  private readonly now: () => number;

  constructor(now: () => number = Date.now) {
    this.now = now;
  }

  // ---- reading ----

  get size() {
    return this.elements.size;
  }
  get(id: ElementId) {
    return this.elements.get(id);
  }
  box(id: ElementId) {
    return this.boxes.get(id);
  }
  /** Oldest first, which is also the order to draw in. */
  all(): readonly Element[] {
    return (this.sorted ??= [...this.elements.values()].sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : 1)));
  }
  near(area: Rect): Element[] {
    const found = new Set<ElementId>();
    const wide = (area.width / CELL) * (area.height / CELL) > 2000;
    if (wide) return this.all().filter((e) => overlaps(this.boxes.get(e.id)!, area));
    this.eachCell(area, (key) => this.cells.get(key)?.forEach((id) => found.add(id)));
    return [...found]
      .filter((id) => overlaps(this.boxes.get(id)!, area))
      .map((id) => this.elements.get(id)!)
      .sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : 1));
  }
  /** Around everything on the page. */
  extent(): Rect | null {
    let all: Rect | null = null;
    for (const box of this.boxes.values()) all = union(all, box);
    return all;
  }

  // ---- changing ----

  /** Add and remove together, as one step that undo takes back. Returns the new elements. */
  change(add: readonly NewElement[], remove: Iterable<ElementId> = [], { history = true } = {}): Element[] {
    const removed = [...remove].flatMap((id) => this.elements.get(id) ?? []);
    if (!add.length && !removed.length) return [];
    let dirty: Rect | null = null;
    for (const e of removed) dirty = union(dirty, this.take(e.id));
    const added = add.map((e) => this.insert(e));
    for (const e of added) dirty = union(dirty, this.boxes.get(e.id)!);
    if (history) {
      this.undos.push({ added: added.map((e) => e.id), removed });
      if (this.undos.length > 300) this.undos.shift();
      this.redos = [];
    }
    this.tell({ dirty, remote: false });
    return added;
  }

  /** Join the last `count` steps, so that one undo takes them all back. */
  joinSteps(count: number) {
    const steps = this.undos.splice(Math.max(0, this.undos.length - count));
    if (!steps.length) return;
    const made = new Set(steps.flatMap((s) => s.added));
    this.undos.push({
      added: [...made].filter((id) => this.elements.has(this.current(id))),
      removed: steps.flatMap((s) => s.removed).filter((e) => !made.has(e.id)),
    });
  }

  get canUndo() {
    return this.undos.length > 0;
  }
  get canRedo() {
    return this.redos.length > 0;
  }
  undo(): boolean {
    return this.reverse(this.undos, this.redos);
  }
  redo(): boolean {
    return this.reverse(this.redos, this.undos);
  }

  private reverse(from: Step[], to: Step[]): boolean {
    const step = from.pop();
    if (!step) return false;
    const leaving = step.added.flatMap((id) => this.elements.get(this.current(id)) ?? []);
    let dirty: Rect | null = null;
    for (const e of leaving) dirty = union(dirty, this.take(e.id));
    const back = step.removed.map((old) => {
      const { id, ...rest } = old;
      const copy = this.insert(rest as NewElement);
      this.renamed.set(this.current(id), copy.id);
      return copy;
    });
    for (const e of back) dirty = union(dirty, this.boxes.get(e.id)!);
    to.push({ added: back.map((e) => e.id), removed: leaving });
    this.tell({ dirty, remote: false });
    return true;
  }

  private current(id: ElementId): ElementId {
    let at = id;
    for (let next = this.renamed.get(at); next; next = this.renamed.get(at)) at = next;
    return at;
  }

  private insert(e: NewElement): Element {
    if (!this.chunk || this.chunk.parts >= MAX_PARTS || this.chunk.chars > MAX_CHARS) {
      this.save();
      this.chunk = { id: newId(), startedAt: this.now(), next: 0, parts: 0, chars: 0, heard: [] };
    }
    this.listen(e.at);
    const made = { ...settle(e), id: makeId(this.chunk.id, this.chunk.next++) } as Element;
    this.put(made);
    this.waiting.add.push(made);
    return made;
  }

  // ---- what was being recorded ----

  /** Ties something just written to the recording that is running. What was moved or brought back is tied already. */
  private listen(at: number) {
    const now = this.hearing?.();
    // Older things being moved belong to when they were written, and nobody writes one stroke for this long.
    if (!now || this.now() - at > 30_000 || this.heardAt(at)) return;
    const seconds = now.paused ? now.into : now.into - (this.now() - at) / 1000;
    // From before it started.
    if (seconds < -DRIFT) return;
    const { heard, id } = this.chunk!;
    const last = heard.at(-1);
    const same = last && last.recordingId === now.recordingId && last.segment === now.segment && !!last.still === now.paused && at >= last.from &&
      Math.abs(last.seconds + (last.still ? 0 : (at - last.from) / 1000) - seconds) < DRIFT;
    if (same) last.to = Math.max(last.to, at);
    else heard.push({ recordingId: now.recordingId, from: at, to: at, segment: now.segment, seconds: Math.max(0, Math.round(seconds * 100) / 100), ...(now.paused ? { still: true as const } : {}) });
    this.heard.set(id, heard);
  }
  /** What was being recorded when something was written: which recording, which piece of it, and how far into that. */
  heardAt(at: number): Moment | null {
    for (const list of this.heard.values()) {
      // Moments are stored to a hundredth of a second.
      for (const h of list) if (at >= h.from - 10 && at <= h.to + 10) return { recordingId: h.recordingId, segment: h.segment, seconds: Math.max(0, h.seconds + (h.still ? 0 : (at - h.from) / 1000)) };
    }
    return null;
  }
  /** Every recording that was running while something here was written. */
  recordings(): string[] {
    return [...new Set([...this.heard.values()].flatMap((list) => list.map((h) => h.recordingId)))];
  }

  /** Remove for good, and return the area it covered. */
  private take(id: ElementId): Rect | null {
    const box = this.drop(id);
    this.gone.add(id);
    this.waiting.remove.push(id);
    return box;
  }

  // ---- saving ----

  private ready: Save[] = [];

  get unsaved() {
    return this.ready.length > 0 || this.waiting.add.length > 0 || this.waiting.remove.length > 0;
  }

  /** Close what is waiting into a part. Something added and removed since the last save needs no saving. */
  private save() {
    const never = new Set(this.waiting.remove.filter((id) => this.waiting.add.some((e) => e.id === id)));
    const add = this.waiting.add.filter((e) => !never.has(e.id));
    const remove = this.waiting.remove.filter((id) => !never.has(id));
    this.waiting = { add: [], remove: [] };
    if (!add.length && !remove.length) return;
    const c = (this.chunk ??= { id: newId(), startedAt: this.now(), next: 0, parts: 0, chars: 0, heard: [] });
    const data = packPart({ add, remove }, c.id, c.startedAt);
    const key = `p${c.parts}` as const;
    this.read.set(`${c.id}/${key}`, data);
    this.ready.push({ chunk: c.id, startedAt: c.startedAt, key, data, first: c.parts === 0, heard: c.heard.map((h) => ({ ...h })), files: [...new Set(add.flatMap((e) => (e.kind === 'image' ? [e.file] : [])))] });
    c.parts++;
    c.chars += data.length;
  }

  /** What to write now. Give it back with `unsave` if the write fails. */
  takeSaves(): Save[] {
    this.save();
    const out = this.ready;
    this.ready = [];
    return out;
  }
  unsave(saves: readonly Save[]) {
    this.ready.unshift(...saves);
  }

  /** Merge what is stored. Safe to call again with the same chunks, or with some missing. */
  merge(chunks: readonly ChunkData[]): boolean {
    let dirty: Rect | null = null;
    let changed = false;
    for (const c of chunks) {
      if (c.heard && c.id !== this.chunk?.id) this.heard.set(c.id, c.heard);
      for (const key of partKeys(c)) {
        const data = c[key]!;
        const name = `${c.id}/${key}`;
        if (this.read.get(name) === data) continue;
        this.read.set(name, data);
        let part;
        try {
          part = unpackPart(data, c.id, c.startedAt);
        } catch (error) {
          // One bad part must not hide the rest of the page.
          if (error instanceof NewerInkError) this.newer = true;
          else console.error('Some writing could not be read', name, error);
          continue;
        }
        if (part.unknown) this.newer = true;
        for (const id of part.remove) {
          if (this.gone.has(id)) continue;
          this.gone.add(id);
          const box = this.drop(id);
          if (box) [dirty, changed] = [union(dirty, box), true];
        }
        for (const e of part.add) {
          if (this.gone.has(e.id) || this.elements.has(e.id)) continue;
          this.put(e);
          [dirty, changed] = [union(dirty, this.boxes.get(e.id)!), true];
        }
      }
    }
    if (changed) this.tell({ dirty, remote: true });
    return changed;
  }

  /** Whether this has been erased here or on any device read so far. */
  isGone(id: ElementId) {
    return this.gone.has(id);
  }

  // ---- the rest ----

  onChange(listener: (change: DocChange) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
  private tell(change: DocChange) {
    for (const listener of [...this.listeners]) listener(change);
  }

  private eachCell(r: Rect, visit: (key: string) => void) {
    for (let x = Math.floor(r.x / CELL); x <= Math.floor((r.x + r.width) / CELL); x++) {
      for (let y = Math.floor(r.y / CELL); y <= Math.floor((r.y + r.height) / CELL); y++) visit(`${x},${y}`);
    }
  }
  private put(e: Element) {
    const box = bounds(e);
    this.elements.set(e.id, e);
    this.boxes.set(e.id, box);
    const last = this.sorted?.at(-1);
    // Writing nearly always goes on the end, so keep the order instead of sorting again.
    if (this.sorted && (!last || last.at < e.at || (last.at === e.at && last.id < e.id))) this.sorted.push(e);
    else this.sorted = null;
    this.eachCell(box, (key) => {
      const cell = this.cells.get(key);
      if (cell) cell.add(e.id);
      else this.cells.set(key, new Set([e.id]));
    });
  }
  private drop(id: ElementId): Rect | null {
    const box = this.boxes.get(id);
    if (!box) return null;
    this.eachCell(box, (key) => this.cells.get(key)?.delete(id));
    this.elements.delete(id);
    this.boxes.delete(id);
    this.sorted = null;
    return box;
  }
}
