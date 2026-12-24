/** Everything on a page is an element. Elements are added and removed, never changed. */

/** `<chunk id>:<number in that chunk>`. Unique everywhere, forever. */
export type ElementId = string;

export type Tool = 'pen' | 'ballpoint' | 'fountain' | 'pencil' | 'highlighter';
export const TOOLS: readonly Tool[] = ['pen', 'ballpoint', 'fountain', 'pencil', 'highlighter'];

/** `free` is what the hand drew. The rest are clean shapes, held as their corner points. */
export type Shape = 'free' | 'line' | 'polygon' | 'ellipse' | 'arrow';
export const SHAPES: readonly Shape[] = ['free', 'line', 'polygon', 'ellipse', 'arrow'];

/** `#rrggbb` */
export type Colour = string;
/** Above the page or document itself. 0 is notes, 1 is extra. */
export type Layer = 0 | 1;

export interface Style {
  tool: Tool;
  colour: Colour;
  /** In points, at middling pressure. */
  width: number;
}

/**
 * Samples, one after another, `STRIDE` numbers each:
 * x, y (points), pressure (0 to 1), altitude (radians, upright is half pi), azimuth (radians), time (ms from the first).
 */
export type Samples = Float32Array;
export const STRIDE = 6;
export const UPRIGHT = Math.PI / 2;

interface Base {
  id: ElementId;
  layer: Layer;
  /** When it was first put down, in epoch milliseconds. Kept when it is moved, so it still matches a recording. */
  at: number;
}

export interface Stroke extends Base {
  kind: 'stroke';
  style: Style;
  shape: Shape;
  /** For an ellipse: centre, end of one axis, end of the other. */
  points: Samples;
}

/** A strip that hides what is under it until tapped. */
export interface Tape extends Base {
  kind: 'tape';
  colour: Colour;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  width: number;
}

export interface TextBox extends Base {
  kind: 'text';
  x: number;
  y: number;
  /** Lines wrap to this. */
  width: number;
  size: number;
  colour: Colour;
  text: string;
}

export interface Picture extends Base {
  kind: 'image';
  /** Id of a file record: the SHA-256 of its contents. */
  file: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

/** A link to something else in the app. */
export interface LinkBox extends Base {
  kind: 'link';
  x: number;
  y: number;
  width: number;
  /** An item id, optionally with `?page=3`. Never a web address. */
  to: string;
  label: string;
}

export type Element = Stroke | Tape | TextBox | Picture | LinkBox;
type Without<E> = E extends unknown ? Omit<E, 'id'> : never;
/** An element that has not been given an id yet. */
export type NewElement = Without<Element>;

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}
export interface Point {
  x: number;
  y: number;
}
