import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { outline, smooth } from '../src/brush';
import { thin } from '../src/codec';
import { distanceToSegment } from '../src/geometry';
import { LiveInk } from '../src/live';
import { dice, penStroke, writePages } from '../src/sample';
import { type Samples, STRIDE, type Style } from '../src/types';

type Line = [x: number, y: number][];
/** Readings in one frame, from a pencil that reports 240 times a second. */
const FRAME = 4 * STRIDE;
const STYLE: Style = { tool: 'pen', colour: '#0b0b0b', width: 1.4 };

/** The live ink, on canvases that remember only the middle of each line. */
function ink() {
  const lines: Line[] = [];
  const canvas = () => {
    const line: Line = [];
    lines.push(line);
    const ctx = {
      setTransform() {}, beginPath() {}, stroke() {}, fill() {},
      clearRect: () => void (line.length = 0),
      arc: (x: number, y: number) => void line.push([x, y]),
      moveTo: (x: number, y: number) => void line.push([x, y]),
      quadraticCurveTo(cx: number, cy: number, x: number, y: number) {
        const [ax, ay] = line.at(-1)!;
        for (const t of [0.25, 0.5, 0.75, 1]) line.push([(1 - t) ** 2 * ax + 2 * t * (1 - t) * cx + t * t * x, (1 - t) ** 2 * ay + 2 * t * (1 - t) * cy + t * t * y]);
      },
    };
    return { style: {}, setAttribute() {}, remove() {}, getContext: () => ctx };
  };
  vi.stubGlobal('document', { createElement: canvas });
  const live = new LiveInk({ append() {} } as unknown as HTMLElement, 1, 1);
  return { live, shown: (): Line => lines.flat() };
}
const far = (from: Line, to: Line) =>
  Math.max(...from.map(([x, y]) => {
    let least = Math.hypot(x - to[0]![0], y - to[0]![1]);
    for (let i = 1; i < to.length; i++) least = Math.min(least, distanceToSegment(x, y, ...to[i - 1]!, ...to[i]!));
    return least;
  }));
const kept = (raw: Samples): Line => {
  const o = outline(thin(smooth(raw)), STYLE);
  return Array.from({ length: o.length / 3 }, (_, i) => [o[3 * i]!, o[3 * i + 1]!]);
};
/** A less steady hand than the samples have. */
const shaky = (points: Samples, seed: number) => {
  const random = dice(seed);
  const out = points.slice();
  for (let i = 0; i < out.length; i += STRIDE) for (const f of [0, 1]) out[i + f] = out[i + f]! + (random() + random() - 1) * 0.15;
  return out;
};
const letters = writePages({ words: 40, seed: 5 }).flat().flatMap((e) => (e.kind === 'stroke' ? [e.points] : []));
const place = dice(8);
const quick = Array.from({ length: 40 }, (_, i) => penStroke(Array.from({ length: 5 }, (_, k) => [k * 60 + place() * 20, place() * 90] as const), dice(i), 900));

describe('ink under the pencil', () => {
  let pencil: ReturnType<typeof ink>;
  beforeEach(() => void (pencil = ink()));
  afterEach(() => void vi.unstubAllGlobals());

  for (const [name, strokes] of [['small letters', letters], ['quick strokes', quick]] as const) {
    it(`reaches the newest reading every frame, and hardly moves when the pencil lifts: ${name}`, () => {
      const moved: number[] = [];
      strokes.forEach((clean, seed) => {
        const raw = shaky(clean, seed);
        pencil.live.begin([1, 0, 0, 1, 0, 0], STYLE, false);
        for (let i = 0; i < raw.length; i += FRAME) {
          const part = raw.slice(i, i + FRAME);
          pencil.live.add(part);
          pencil.live.tail(new Float32Array());
          // Nothing trails behind: the line ends where the pencil is.
          expect(pencil.shown().at(-1)).toEqual([part.at(-STRIDE), part.at(1 - STRIDE)]);
        }
        const [before, after] = [pencil.shown(), kept(raw)];
        moved.push(Math.max(far(before, after), far(after, before)));
      });
      moved.sort((a, b) => a - b);
      // In points, 0.35 mm each. Measured 0.13 and 0.31 for letters, 0.17 and 0.39 for quick strokes.
      expect(moved[moved.length >> 1]).toBeLessThan(0.2);
      expect(moved.at(-1)).toBeLessThan(0.45);
    });
  }

  it('costs the same at the end of a long stroke as at the start', () => {
    // Counted, not timed, so that a busy computer cannot fail it.
    const long = penStroke(Array.from({ length: 160 }, (_, i) => [i * 8, (i % 2) * 20] as const), dice(3), 250);
    pencil.live.begin([1, 0, 0, 1, 0, 0], STYLE, false);
    const added: number[] = [];
    for (let i = 0; i + FRAME <= long.length; i += FRAME) {
      const before = pencil.shown().length;
      pencil.live.add(long.slice(i, i + FRAME));
      added.push(pencil.shown().length - before);
    }
    expect(added.length).toBeGreaterThan(300);
    expect(new Set(added.slice(1)).size).toBe(1);
  });
});
