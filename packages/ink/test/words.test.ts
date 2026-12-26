import { describe, expect, it } from 'vitest';
import { PageDoc } from '../src/doc';
import { UPRIGHT, type NewElement, type Stroke } from '../src/types';
import { bands, inkLines, inkStamp, placeWords, upright } from '../src/words';

let at = 1_700_000_000_000;
const stroke = (x: number, y: number, w = 10, h = 12, tool: 'pen' | 'highlighter' = 'pen'): NewElement =>
  ({ kind: 'stroke', layer: 0, at: (at += 200), style: { tool, colour: '#0b0b0b', width: 1 }, shape: 'free', points: Float32Array.from([x, y, 0.5, UPRIGHT, 0, 0, x + w, y + h, 0.5, UPRIGHT, 0, 80]) });
/** A word of `letters` strokes. */
const word = (x: number, y: number, letters: number) => Array.from({ length: letters }, (_, i) => stroke(x + i * 13, y));
const doc = (add: NewElement[]) => {
  const d = new PageDoc();
  d.change(add);
  return d;
};
const strokes = (d: PageDoc) => d.all() as Stroke[];

describe('the stamp of what was read', () => {
  it('changes with writing and erasing, not with moving, recolouring, highlighting or undoing', () => {
    const d = doc(word(50, 100, 5));
    const first = inkStamp(d);
    d.change([stroke(50, 100, 90, 4, 'highlighter')]);
    expect(inkStamp(d)).toBe(first);
    const e = strokes(d)[2]!;
    const { id, ...rest } = e;
    d.change([{ ...rest, points: e.points.map((v, i) => (i % 6 === 0 ? v + 40 : v)), style: { ...e.style, colour: '#d3221c' } }], [id]);
    expect(inkStamp(d)).toBe(first);
    const last = strokes(d).findLast((s) => s.style.tool === 'pen')!;
    d.change([], [last.id]);
    expect(inkStamp(d)).not.toBe(first);
    d.undo();
    expect(inkStamp(d)).toBe(first);
    d.change([stroke(300, 100)]);
    expect(inkStamp(d)).not.toBe(first);
  });
  it('is the same on a device that got the page by sync, and empty without writing', () => {
    const d = doc(word(50, 100, 5));
    const other = new PageDoc();
    const saves = d.takeSaves();
    other.merge(saves.map((s) => ({ id: s.chunk, startedAt: s.startedAt, [s.key]: s.data }) as never));
    expect(other.size).toBe(5);
    expect(inkStamp(other)).toBe(inkStamp(d));
    expect(inkStamp(new PageDoc())).toBe('');
  });
});

describe('where words are', () => {
  const page = [...word(50, 100, 5), ...word(150, 102, 3), ...word(50, 140, 4)];
  it('finds lines, with dots and crossings on the line they belong to', () => {
    const lines = inkLines(strokes(doc([...page, stroke(60, 95, 1, 1)])));
    expect(lines.map((l) => l.length)).toEqual([9, 4]);
  });
  it('gives each word its own box when lines agree', () => {
    const found = placeWords('# Gamma ray\n- **beta**', strokes(doc(page)));
    expect(found.map((w) => [w.text, w.rough])).toEqual([['Gamma', false], ['ray', false], ['beta', false]]);
    expect(found[1]!.box.x).toBeGreaterThan(140);
    expect(found[1]!.box.x + found[1]!.box.width).toBeLessThan(200);
    expect(found[2]!.box.y).toBeGreaterThan(130);
  });
  it('gives the whole line when it can only guess', () => {
    const found = placeWords('Gamma ray beta', strokes(doc(page)));
    expect(found.every((w) => w.rough)).toBe(true);
    expect(found.map((w) => w.box.y > 130)).toEqual([false, false, true]);
  });
  it('works on a page that was turned', () => {
    // Written while the page was on its side: what is seen at (x, y) is stored at (y, height - x).
    const size = { width: 600, height: 800 };
    const d = doc(page.map((e) => {
      const s = e as Stroke;
      const points = s.points.slice();
      for (let i = 0; i < points.length; i += 6) [points[i], points[i + 1]] = [s.points[i + 1]!, size.height - s.points[i]!];
      return { ...s, points };
    }));
    const turned = { ...size, turned: 90 as const };
    expect(upright(strokes(d), turned)[0]!.points[0]).toBeCloseTo(50, 1);
    const ray = placeWords('Gamma ray\nbeta', strokes(d), turned)[1]!.box;
    expect(ray.y + ray.height).toBeLessThan(size.height - 140);
    expect(ray.x).toBeGreaterThan(95);
    expect(ray.x + ray.width).toBeLessThan(125);
  });
  it('cuts a long page between lines, and loses nothing', () => {
    const long = strokes(doc(Array.from({ length: 60 }, (_, i) => word(50, 40 + i * 40, 4)).flat()));
    const parts = bands(long, 1000);
    expect(parts.length).toBe(3);
    expect(parts.flat().length).toBe(long.length);
    for (const p of parts) expect(p.length % 4).toBe(0);
  });
  it('has nothing to say about nothing', () => {
    expect(placeWords('word', [])).toEqual([]);
    expect(placeWords('', strokes(doc(page)))).toEqual([]);
  });
});

describe('ink and a recording', () => {
  /** A page written on while something records, with a clock that the test moves. */
  function lecture() {
    let now = 1_000_000;
    const d = new PageDoc(() => now);
    const sound = { recordingId: 'r1', segment: 0, into: 0, paused: false, on: true };
    d.hearing = () => (sound.on ? sound : null);
    return {
      d, sound,
      pass: (s: number) => {
        now += s * 1000;
        if (sound.on && !sound.paused) sound.into += s;
      },
      write: () => d.change([{ ...stroke(50, 50), at: now } as NewElement])[0]!,
    };
  }
  it('ties writing to its moment, through pauses, and stays quiet otherwise', () => {
    const { d, sound, pass, write } = lecture();
    sound.on = false;
    const before = write();
    pass(20);
    sound.on = true;
    pass(10);
    const a = write();
    pass(30);
    const b = write();
    sound.paused = true;
    pass(300);
    const c = write();
    pass(60);
    const c2 = write();
    sound.paused = false;
    pass(5);
    const e = write();
    const at = (x: { at: number }) => d.heardAt(x.at)?.seconds;
    expect(d.heardAt(before.at)).toBeNull();
    expect([a, b, c, c2, e].map(at)).toEqual([10, 40, 40, 40, 45]);
    // Few stretches, however much is written.
    const [save] = d.takeSaves();
    expect(save!.heard.length).toBe(3);
    const other = new PageDoc();
    other.merge([{ id: save!.chunk, startedAt: save!.startedAt, heard: save!.heard, [save!.key]: save!.data } as never]);
    expect(other.all().map((x) => other.heardAt(x.at)?.seconds)).toEqual([undefined, 10, 40, 40, 40, 45]);
    expect(other.recordings()).toEqual(['r1']);
  });
  it('keeps the moment when ink is moved later, and does not tie old ink to a new recording', () => {
    const { d, sound, pass, write } = lecture();
    pass(12);
    const a = write();
    pass(600);
    const { id, ...rest } = a;
    const [moved] = d.change([{ ...rest, layer: 1 } as NewElement], [id]);
    expect(d.heardAt(moved!.at)?.seconds).toBe(12);
    sound.on = false;
    const old = write();
    pass(100);
    Object.assign(sound, { on: true, recordingId: 'r2', into: 0, paused: true });
    const { id: oldId, ...oldRest } = old;
    const [again] = d.change([oldRest as NewElement], [oldId]);
    expect(d.heardAt(again!.at)).toBeNull();
  });
});
