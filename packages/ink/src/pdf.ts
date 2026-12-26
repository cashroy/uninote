import type { InkPage } from '@uninote/core';
import type { Look, Path } from './brush';
import { LINE_HEIGHT } from './geometry';
import { paintAll, type PaintOptions, paintPaper, type Surface } from './paint';
import type { Colour, Element, Rect } from './types';

/** A picture ready to go into a file. JPEG goes in as it is. */
export type PdfPicture = { width: number; height: number } & ({ jpeg: Uint8Array } | { rgba: Uint8Array | Uint8ClampedArray });

export interface PdfPage {
  page: Pick<InkPage, 'width' | 'height' | 'template' | 'colour' | 'turned'>;
  elements: readonly Element[];
  /** A document page underneath, in place of paper. */
  under?: PdfPicture;
  /** Leave the paper out, for ink that goes on top of a page of another file. */
  clear?: boolean;
  /** Words read from the handwriting, put in unseen so that the file can be searched and copied from. */
  words?: readonly { text: string; box: Rect }[];
}

export interface PdfOptions extends Partial<Omit<PaintOptions, 'dark'>> {
  title: string;
  pictures?: ReadonlyMap<string, PdfPicture>;
  /** Draws text that the built-in PDF font has no letters for. */
  drawText?: (text: string, size: number, colour: Colour) => PdfPicture | null;
  /** Called after each page, from 0 to 1. */
  progress?: (done: number) => void;
  signal?: AbortSignal;
}

const num = (v: number) => String(Math.round(v * 100) / 100);
const rgb = (c: Colour) => {
  const n = parseInt(c.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => num(v / 255)).join(' ');
};

/** Leaving out points this close to the line, in points, cannot be seen even in fine print. */
const FINE = 0.04;

/** Points are whole hundredths, counted from where the stroke starts, which takes half the space. */
class PdfPath implements Path {
  start: [x: number, y: number] | null = null;

  readonly out: string[] = [];
  /** Straight pieces not written yet, starting from where the pen is. */
  private run: [x: number, y: number][] = [];
  moveTo(x: number, y: number) {
    this.flush();
    this.start ??= [Number(num(x)), Number(num(y))];
    this.run = [[x, y]];
    this.out.push(`${this.at(x, y)} m`);
  }
  lineTo(x: number, y: number) {
    this.run.push([x, y]);
  }
  bezierCurveTo(a: number, b: number, c: number, d: number, x: number, y: number) {
    this.flush();
    this.run = [[x, y]];
    this.out.push(`${this.at(a, b)} ${this.at(c, d)} ${this.at(x, y)} c`);
  }
  closePath() {
    this.flush();
    this.out.push('h');
  }
  private at(x: number, y: number) {
    return `${Math.round((x - this.start![0]) * 100)} ${Math.round((y - this.start![1]) * 100)}`;
  }
  /** Write the waiting pieces, without the points that make no difference. */
  flush() {
    const { run } = this;
    const keep = new Set<number>([run.length - 1]);
    const spans: [number, number][] = [[0, run.length - 1]];
    for (let next = spans.pop(); next; next = spans.pop()) {
      const [a, b] = next;
      const [ax, ay, dx, dy] = [run[a]?.[0] ?? 0, run[a]?.[1] ?? 0, (run[b]?.[0] ?? 0) - (run[a]?.[0] ?? 0), (run[b]?.[1] ?? 0) - (run[a]?.[1] ?? 0)];
      const length2 = dx * dx + dy * dy;
      let [far, at] = [FINE, -1];
      for (let i = a + 1; i < b; i++) {
        const [px, py] = [run[i]![0] - ax, run[i]![1] - ay];
        const f = length2 ? Math.min(1, Math.max(0, (px * dx + py * dy) / length2)) : 0;
        const off = Math.hypot(px - f * dx, py - f * dy);
        if (off > far) [far, at] = [off, i];
      }
      if (at < 0) continue;
      keep.add(at);
      spans.push([a, at], [at, b]);
    }
    for (let i = 1; i < run.length; i++) if (keep.has(i)) this.out.push(`${this.at(...run[i]!)} l`);
    this.run = run.slice(-1);
  }
}

// Widths of the letters from space to ~ in Helvetica, in thousandths of the size.
const WIDTHS = [
  278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556,
  1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556,
  333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584,
];
const EXTRA = new Map([...'€‚ƒ„…†‡ˆ‰Š‹Œ'].map((c, i) => [c, [128, 130, 131, 132, 133, 134, 135, 136, 137, 138, 139, 140][i]!] as const).concat([...'‘’“”•–—˜™š›œ'].map((c, i) => [c, 145 + i] as const)));
/** The letter's number in the font's own table, or undefined when it has none. */
const letter = (c: string) => {
  const n = c.codePointAt(0)!;
  return (n >= 32 && n < 127) || (n >= 160 && n < 256) ? n : EXTRA.get(c);
};
const widthOf = (text: string, size: number) => [...text].reduce((s, c) => s + (WIDTHS[letter(c)! - 32] ?? 556), 0) * (size / 1000);
const literal = (text: string) => `<${[...text].map((c) => (letter(c) ?? 63).toString(16).padStart(2, '0')).join('')}>`;
const unicode = (text: string) => `<FEFF${Array.from({ length: text.length }, (_, i) => text.charCodeAt(i).toString(16).padStart(4, '0')).join('')}>`;

const deflate = async (data: Uint8Array): Promise<Uint8Array> =>
  new Uint8Array(await new Response(new Blob([data as Uint8Array<ArrayBuffer>]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer());

/** The numbered parts of a PDF file, and the table that finds them. */
class File {
  private readonly parts: Uint8Array[] = [];
  private readonly starts: number[] = [];
  private size = 0;
  private readonly encoder = new TextEncoder();
  constructor() {
    this.write('%PDF-1.7\n');
    this.bytes(Uint8Array.of(37, 200, 201, 202, 203, 10));
  }
  private bytes(b: Uint8Array) {
    this.parts.push(b);
    this.size += b.length;
  }
  private write(s: string) {
    this.bytes(this.encoder.encode(s));
  }
  reserve(): number {
    return this.starts.push(0);
  }
  object(contents: string, id = this.reserve()): number {
    this.starts[id - 1] = this.size;
    this.write(`${id} 0 obj\n${contents}\nendobj\n`);
    return id;
  }
  stream(dict: string, data: Uint8Array, id = this.reserve()): number {
    this.starts[id - 1] = this.size;
    this.write(`${id} 0 obj\n<<${dict}/Length ${data.length}>>\nstream\n`);
    this.bytes(data);
    this.write('\nendstream\nendobj\n');
    return id;
  }
  async packed(dict: string, data: Uint8Array): Promise<number> {
    return this.stream(`${dict}/Filter/FlateDecode`, await deflate(data));
  }
  done(root: number, info: number): Blob {
    const at = this.size;
    this.write(`xref\n0 ${this.starts.length + 1}\n0000000000 65535 f \n${this.starts.map((s) => `${String(s).padStart(10, '0')} 00000 n \n`).join('')}`);
    this.write(`trailer\n<</Size ${this.starts.length + 1}/Root ${root} 0 R/Info ${info} 0 R>>\nstartxref\n${at}\n%%EOF\n`);
    return new Blob(this.parts as Uint8Array<ArrayBuffer>[], { type: 'application/pdf' });
  }
}

class PdfSurface implements Surface {
  readonly out: string[] = [];
  readonly alphas = new Set<number>();
  readonly images = new Map<string, PdfPicture>();
  private readonly options: PdfOptions;
  constructor(options: PdfOptions) {
    this.options = options;
  }
  shape(l: Look, colour: Colour) {
    const path = new PdfPath();
    l.build(path);
    path.flush();
    if (!path.start) return;
    const alpha = Math.round(l.alpha * 100);
    this.alphas.add(alpha);
    this.out.push('q', `/A${alpha} gs .01 0 0 .01 ${path.start.map(num).join(' ')} cm`);
    if (l.how === 'fill') this.out.push(`${rgb(colour)} rg`, ...path.out, 'f');
    else this.out.push(`${rgb(colour)} RG`, `${num(l.width * 100)} w ${l.flat ? 0 : 1} J 1 j`, ...path.out, 'S');
    this.out.push('Q');
  }
  picture(name: string, picture: PdfPicture, r: Rect) {
    this.images.set(name, picture);
    // Pictures have their own upward y.
    this.out.push('q', `${num(r.width)} 0 0 ${num(-r.height)} ${num(r.x)} ${num(r.y + r.height)} cm`, `/${name} Do`, 'Q');
  }
  image(file: string, r: Rect) {
    const picture = this.options.pictures?.get(file);
    if (picture) this.picture(`I${file.slice(0, 16)}`, picture, r);
  }
  text(lines: string[], x: number, y: number, size: number, colour: Colour, bold?: boolean) {
    lines.forEach((line, i) => {
      if (!line.trim()) return;
      const base = y + size * (LINE_HEIGHT * i + 1.02);
      const plain = [...line].every((c) => letter(c) !== undefined);
      const drawn = plain ? null : this.options.drawText?.(line, size, colour);
      if (drawn) {
        this.out.push(`/Span<</ActualText${unicode(line)}>>BDC`);
        const height = size * LINE_HEIGHT;
        this.picture(`T${this.images.size}`, drawn, { x, y: base - size * 1.02, width: (drawn.width / drawn.height) * height, height });
        this.out.push('EMC');
        return;
      }
      this.out.push('BT', `/F${bold ? 2 : 1} ${num(size)} Tf ${rgb(colour)} rg`, `1 0 0 -1 ${num(x)} ${num(base)} Tm`, `${literal(line)} Tj`, 'ET');
    });
  }
  measure(text: string, size: number) {
    return widthOf(text, size);
  }
  /** Text nobody sees, stretched over where it was written. */
  hiddenWord(text: string, box: Rect) {
    const size = Math.max(4, box.height * 0.8);
    const plain = [...text].map((c) => (letter(c) === undefined ? '?' : c)).join('');
    const stretch = Math.min(1000, Math.max(10, (box.width / (widthOf(plain, size) || 1)) * 100));
    this.out.push(
      `/Span<</ActualText${unicode(text)}>>BDC`, 'BT', `3 Tr ${num(stretch)} Tz /F1 ${num(size)} Tf`,
      `1 0 0 -1 ${num(box.x)} ${num(box.y + box.height * 0.85)} Tm`, `${literal(plain)} Tj`, '100 Tz 0 Tr', 'ET', 'EMC',
    );
  }
}

/** Write pages to a PDF. Ink stays as sharp curves, not pictures. */
export async function toPdf(pages: AsyncIterable<PdfPage> | Iterable<PdfPage>, options: PdfOptions & { count?: number }): Promise<Blob> {
  const file = new File();
  const tree = file.reserve();
  const fonts = [
    file.object('<</Type/Font/Subtype/Type1/BaseFont/Helvetica/Encoding/WinAnsiEncoding>>'),
    file.object('<</Type/Font/Subtype/Type1/BaseFont/Helvetica-Bold/Encoding/WinAnsiEncoding>>'),
  ];
  const images = new Map<PdfPicture, number>();
  const alphas = new Map<number, number>();
  const kids: number[] = [];

  const addImage = async (p: PdfPicture): Promise<number> => {
    const known = images.get(p);
    if (known) return known;
    const size = `/Type/XObject/Subtype/Image/Width ${p.width}/Height ${p.height}/BitsPerComponent 8`;
    let id: number;
    if ('jpeg' in p) id = file.stream(`${size}/ColorSpace/DeviceRGB/Filter/DCTDecode`, p.jpeg);
    else {
      const n = p.width * p.height;
      const colour = new Uint8Array(n * 3);
      const alpha = new Uint8Array(n);
      for (let i = 0; i < n; i++) {
        colour.set(p.rgba.subarray(i * 4, i * 4 + 3), i * 3);
        alpha[i] = p.rgba[i * 4 + 3]!;
      }
      const mask = alpha.some((a) => a < 255) ? await file.packed(`${size}/ColorSpace/DeviceGray`, alpha) : null;
      id = await file.packed(`${size}/ColorSpace/DeviceRGB${mask ? `/SMask ${mask} 0 R` : ''}`, colour);
    }
    images.set(p, id);
    return id;
  };

  for await (const { page, elements, under, clear, words } of pages) {
    options.signal?.throwIfAborted();
    const { width, height } = page;
    const s = new PdfSurface(options);
    const whole = { x: 0, y: 0, width, height };
    if (under) s.picture('Under', under, whole);
    else if (!clear) paintPaper(s, page, whole);
    paintAll(s, elements, { ...options, dark: page.colour === 'dark' });
    for (const w of words ?? []) s.hiddenWord(w.text, w.box);
    const contents = await file.packed('', new TextEncoder().encode([`1 0 0 -1 0 ${num(height)} cm`, ...s.out].join('\n')));
    for (const a of s.alphas) if (!alphas.has(a)) alphas.set(a, file.object(`<</Type/ExtGState/ca ${a / 100}/CA ${a / 100}>>`));
    const names: string[] = [];
    for (const [name, picture] of s.images) names.push(`/${name} ${await addImage(picture)} 0 R`);
    kids.push(file.object(
      `<</Type/Page/Parent ${tree} 0 R/MediaBox[0 0 ${num(width)} ${num(height)}]/Rotate ${page.turned}/Contents ${contents} 0 R/Resources<<` +
      `/Font<</F1 ${fonts[0]} 0 R/F2 ${fonts[1]} 0 R>>/ExtGState<<${[...s.alphas].map((a) => `/A${a} ${alphas.get(a)} 0 R`).join('')}>>/XObject<<${names.join('')}>>>>>>`,
    ));
    options.progress?.(options.count ? kids.length / options.count : 0);
  }
  file.object(`<</Type/Pages/Count ${kids.length}/Kids[${kids.map((k) => `${k} 0 R`).join(' ')}]>>`, tree);
  const root = file.object(`<</Type/Catalog/Pages ${tree} 0 R>>`);
  const info = file.object(`<</Title ${unicode(options.title)}/Producer(UniNote)>>`);
  return file.done(root, info);
}
