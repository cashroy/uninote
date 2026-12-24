import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const css = readFileSync(new URL('../src/tokens.css', import.meta.url), 'utf8');
const vars = (block: string) => Object.fromEntries([...block.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map((m) => [m[1]!, m[2]!]));
const [lightCss, rest] = css.split('@media (prefers-color-scheme: dark)') as [string, string];
const [autoCss, forcedCss] = rest.split(":root[data-theme='dark']") as [string, string];
const light = vars(lightCss);
const dark = { ...light, ...vars(forcedCss) };

type Rgb = [number, number, number];
function solid(value: string, over: Rgb): Rgb {
  if (value.startsWith('#')) return [1, 3, 5].map((i) => parseInt(value.slice(i, i + 2), 16)) as Rgb;
  const [r, g, b, a] = value.match(/[\d.]+/g)!.map(Number) as [number, number, number, number];
  return [r, g, b].map((c, i) => c * a + over[i]! * (1 - a)) as Rgb;
}
const luminance = (rgb: Rgb) => {
  const [r, g, b] = rgb.map((c) => (c / 255 <= 0.04045 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4)) as Rgb;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
function contrast(theme: Record<string, string>, front: string, back: string) {
  const b = solid(theme[back]!, [0, 0, 0]);
  const [hi, lo] = [luminance(solid(theme[front]!, b)), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

describe('tokens', () => {
  it('are the same for automatic dark and chosen dark', () => {
    expect(vars(autoCss)).toEqual(vars(forcedCss));
  });

  for (const [name, theme] of Object.entries({ light, dark })) {
    it(`give text 4.5:1 in ${name}`, () => {
      for (const back of ['--canvas', '--soft', '--raised', '--sheet', '--sheet-soft']) {
        for (const front of ['--ink', '--ink-2', '--accent-text']) {
          expect(contrast(theme, front, back), `${front} on ${back}`).toBeGreaterThanOrEqual(4.5);
        }
      }
      expect(contrast(theme, '--accent-text', '--accent-tint')).toBeGreaterThanOrEqual(4.5);
      expect(contrast(theme, '--on-accent', '--accent')).toBeGreaterThanOrEqual(4.5);
    });

    it(`give dots and control borders 3:1 in ${name}`, () => {
      const dots = Object.keys(theme).filter((k) => k.startsWith('--paper-'));
      expect(dots).toHaveLength(9);
      for (const front of [...dots, '--control-line']) {
        for (const back of ['--canvas', '--soft']) expect(contrast(theme, front, back), `${front} on ${back}`).toBeGreaterThanOrEqual(3);
      }
    });
  }
});
