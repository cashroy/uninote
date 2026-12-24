import { type NewElement, STRIDE, type Style, type Tool } from './types';

/**
 * Invented handwriting for tests, measurements and demo pages. It copies the way a pencil reports
 * (240 samples a second, a slow start and end to each stroke, a shaky hand, changing pressure), not
 * any real person's writing. Sizes measured with it are estimates until real pages are measured.
 */

// Letters as strokes on a grid: pairs of hex digits, x then y. y is 0 at the top of a tall letter, 9 on the line.
const LETTERS: Record<string, string> = {
  a: '64424146 1839597a64 63 6869 79', b: '20222629 26445463 6759 4929', c: '6443324146385969', d: '64423225 2849 6866 60 6079', e: '2656 6453432628 395968',
  f: '6150413239 2454', g: '64423346 5766 646a5c3b', h: '20 2529 27446466 69', i: '4346 4859 4041', j: '535a4c2b 5051', k: '2029 6326 4669', l: '30 3658 59',
  m: '1319 1534 3539 3654 5559', n: '2329 25446466 69', o: '54332649 5967 6554', p: '232c 25446467 5929', q: '64432648 6764 6c', r: '2329 25436364', s: '64432446 57593928',
  t: '4147 4969 2464', u: '232849 6763 6369', v: '234963', w: '13294569 83', x: '2369 6329', y: '2347 63 5a3c2c', z: '23632969',
};

/** A repeatable stand-in for Math.random. */
export function dice(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const parse = (text: string) => {
  const digits = text.replace(/ /g, '');
  return Array.from({ length: Math.floor(digits.length / 2) }, (_, i) => [parseInt(digits[2 * i]!, 16), parseInt(digits[2 * i + 1]!, 16)] as const);
};
const GLYPHS = new Map(
  Object.entries(LETTERS).map(([c, all]) => {
    // A dot or a cross is a stroke of its own.
    const parts = all.split(' ');
    const last = parts.length > 1 && 'ijftxk'.includes(c) ? parts.pop() : undefined;
    return [c, [parse(parts.join('')), ...(last ? [parse(last)] : [])]] as const;
  }),
);

const WORDS =
  'the a of and to in is that for it as with on by this base case call stack each time when list value return input size loop proof step sum limit rate change sample mean error data graph node edge tree path cost bound then find show note exam ask about slide twelve recursion function problem smaller version itself until stops'.split(' ');

export interface WritingOptions {
  words: number;
  seed?: number;
  /** Points between the lines. */
  line?: number;
  width?: number;
  height?: number;
  startedAt?: number;
  tool?: Tool;
  wordsPerMinute?: number;
}

/** Pages of made-up notes. Each list is one page. */
export function writePages({ words, seed = 1, line = 24, width = 595, height = 842, startedAt = 1_800_000_000_000, tool = 'pen', wordsPerMinute = 22 }: WritingOptions): NewElement[][] {
  const random = dice(seed);
  const wobble = (by: number) => (random() + random() - 1) * by;
  const pages: NewElement[][] = [[]];
  const scale = (line * 0.5) / 9;
  let [x, y, at] = [64, 72, startedAt];
  let style: Style = { tool, colour: '#0b0b0b', width: 1.4 };
  for (let w = 0; w < words; w++) {
    const wordStart = at;
    const word = WORDS[Math.floor(random() * WORDS.length)]!;
    if (x + word.length * 7 * scale > width - 40 || random() < 0.02) {
      x = 64 + (random() < 0.2 ? 20 : 0);
      y += line;
      if (y > height - 48) {
        y = 72;
        pages.push([]);
      }
      if (random() < 0.12) style = { ...style, colour: random() < 0.6 ? '#0b0b0b' : '#1f5fbf' };
    }
    for (const letter of word) {
      const size = scale * (1 + wobble(0.12));
      for (const shape of GLYPHS.get(letter)!) {
        const points = penStroke(shape.map(([gx, gy]) => [x + (gx + wobble(0.5) + (9 - gy) * 0.15) * size, y + (gy - 9 + wobble(0.5)) * size] as const), random);
        pages.at(-1)!.push({ kind: 'stroke', layer: 0, at: Math.round(at), style, shape: 'free', points });
        at += points[points.length - 1]! + 45 + random() * 70;
      }
      x += 7 * size;
    }
    x += 6 * scale;
    at = Math.max(at + 60, wordStart + (60_000 / wordsPerMinute) * (0.5 + random()));
  }
  return pages;
}

/** What a pencil would report while drawing through these points. */
export function penStroke(path: readonly (readonly [x: number, y: number])[], random = dice(1), speed = 150): Float32Array {
  const spline: [number, number][] = [];
  const p = (i: number) => path[Math.min(path.length - 1, Math.max(0, i))]!;
  if (path.length === 1) spline.push([...p(0)], [p(0)[0] + 0.3, p(0)[1] + 0.2]);
  for (let i = 0; i < path.length - 1; i++) {
    for (let k = 0; k < 12; k++) {
      const t = k / 12;
      const mix = (a: number, b: number, c: number, d: number) =>
        0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t);
      spline.push([mix(p(i - 1)[0], p(i)[0], p(i + 1)[0], p(i + 2)[0]), mix(p(i - 1)[1], p(i)[1], p(i + 1)[1], p(i + 2)[1])]);
    }
  }
  spline.push([...p(path.length - 1)]);
  const lengths = [0];
  for (let i = 1; i < spline.length; i++) lengths.push(lengths[i - 1]! + Math.hypot(spline[i]![0] - spline[i - 1]![0], spline[i]![1] - spline[i - 1]![1]));
  const total = lengths.at(-1)!;
  const n = Math.max(4, Math.round((total / speed + 0.03) * 240));
  const out = new Float32Array(n * STRIDE);
  const [hard, lean, turn] = [0.35 + random() * 0.25, 0.9 + random() * 0.15, 0.7 + random() * 0.2];
  let from = 0;
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1);
    const along = total * t * t * t * (10 - 15 * t + 6 * t * t) * 0.6 + total * t * 0.4;
    while (from < lengths.length - 2 && lengths[from + 1]! < along) from++;
    const f = Math.min(1, (along - lengths[from]!) / (lengths[from + 1]! - lengths[from]! || 1));
    const at = i * STRIDE;
    const shake = () => (random() - 0.5) * 0.06;
    out[at] = spline[from]![0] + f * (spline[from + 1]![0] - spline[from]![0]) + shake();
    out[at + 1] = spline[from]![1] + f * (spline[from + 1]![1] - spline[from]![1]) + shake();
    out[at + 2] = Math.min(1, hard * Math.min(1, 0.25 + 5 * t, 0.2 + 6 * (1 - t)) + (random() - 0.5) * 0.02);
    out[at + 3] = lean + (random() - 0.5) * 0.02;
    out[at + 4] = turn + (random() - 0.5) * 0.02;
    out[at + 5] = (i * 1000) / 240;
  }
  return out;
}
