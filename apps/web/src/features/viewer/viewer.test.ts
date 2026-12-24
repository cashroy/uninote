import { describe, expect, it } from 'vitest';
import { hostileDocx, labDocx, makeDocx, sheetXlsx, slidesPptx } from '../../../../../e2e/samples';
import { readCsv } from './csv';
import { formatOf } from './format';
import { readSheets, sheetText } from './office/sheets';
import { readSlides, slideText } from './office/slides';
import { blockText, readWord } from './office/word';
import { cutTokens, tokensOf } from './tokens';

const bytes = (s: { buffer: Buffer }) => new Uint8Array(s.buffer);

describe('formats', () => {
  it('goes by the name first', () => {
    expect(formatOf({ name: 'a.PDF', mime: '' })).toBe('pdf');
    expect(formatOf({ name: 'Dockerfile', mime: '' })).toBe('code');
    expect(formatOf({ name: 'page.html', mime: 'text/html' })).toBe('code');
    expect(formatOf({ name: 'x', mime: 'image/png' })).toBe('image');
    expect(formatOf({ name: 'x.blend', mime: 'application/octet-stream' })).toBe('other');
  });
});

describe('Word', () => {
  it('reads headings, lists, tables and maths', () => {
    const doc = readWord(bytes(labDocx()), { images: true });
    const all = doc.pages.flat();
    expect(all[0]).toMatchObject({ type: 'text', heading: 1 });
    expect(all.filter((b) => b.type === 'text' && b.list)).toHaveLength(2);
    expect(all.some((b) => b.type === 'table' && b.rows.length === 3)).toBe(true);
    expect(all.flatMap((b) => (b.type === 'text' ? b.runs : [])).find((r) => r.math)?.math).toContain('\\frac');
    expect(all.map(blockText).join('\n')).toContain('Remove by value');
  });
  it('keeps markup as words, and drops links that are not web addresses', () => {
    const all = readWord(bytes(hostileDocx()), { images: true }).pages.flat();
    const runs = all.flatMap((b) => (b.type === 'text' ? b.runs : []));
    expect(runs[0]!.text).toContain('<script>');
    expect(runs.some((r) => r.href)).toBe(false);
    expect(JSON.stringify(all)).not.toContain('evil.example');
  });
  it('refuses what is not a document', () => {
    expect(() => readWord(new Uint8Array([1, 2, 3]), { images: false })).toThrow();
    expect(() => readWord(new Uint8Array(makeDocx('x')).slice(0, 300), { images: false })).toThrow();
  });
});

it('reads slides in order, where they are on the slide', () => {
  const deck = readSlides(bytes(slidesPptx()), { images: true });
  expect(deck.ratio).toBeCloseTo(16 / 9);
  expect(deck.slides.map((s) => s.title)).toEqual(['Memory and learning', 'Working memory', 'The hippocampus']);
  expect(deck.slides[0]!.shapes[0]).toMatchObject({ x: expect.closeTo(0.06) as number, w: expect.closeTo(0.88) as number });
  expect(slideText(deck.slides[1]!)).toContain('Chunking makes room');
});

it('reads sheets', () => {
  const [sheet] = readSheets(bytes(sheetXlsx()));
  expect(sheet).toMatchObject({ name: 'Results' });
  expect(sheet!.rows[1]).toEqual(['One', '21.5', '340']);
  expect(sheetText(sheet!)).toContain('Temperature');
});

it('reads values with commas, quotes and line breaks in them', () => {
  expect(readCsv('a,b\n"x, y","say ""hi"""\n"two\nlines",2', false)).toEqual([['a', 'b'], ['x, y', 'say "hi"'], ['two\nlines', '2']]);
  expect(readCsv('a;b\n1,5;2', false)).toEqual([['a', 'b'], ['1,5', '2']]);
});

it('colours code without changing a letter, however it is cut', () => {
  const code = 'def f(x):\n    """long\n    words"""\n    return x + 1  # done\n';
  const tokens = tokensOf(code, 'py');
  expect(tokens.map((t) => t[0]).join('')).toBe(code);
  expect(tokens.some(([, c]) => c.includes('hljs-keyword'))).toBe(true);
  const cut = cutTokens(tokens, [15, 20, code.length - 35]);
  expect(cut.map((p) => p.map((t) => t[0]).join(''))).toEqual([code.slice(0, 15), code.slice(15, 35), code.slice(35)]);
});
