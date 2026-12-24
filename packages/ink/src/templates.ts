import type { PageColour, PageTemplate } from '@uninote/core';
import { dot, type Path } from './brush';
import type { Colour } from './types';

/** Our own page designs, drawn as lines so that they stay sharp at any zoom and in a PDF. */

export const PAPER: Record<PageColour, Colour> = { white: '#ffffff', cream: '#fbf6e8', dark: '#1d1e21' };
export const PAGE_SIZES = {
  /** A4, so that pages print as they look. */
  portrait: { width: 595, height: 842 },
  landscape: { width: 842, height: 595 },
} as const;

interface Lines {
  colour: Colour;
  width: number;
  /** Filled dots rather than lines. */
  filled?: boolean;
  build: (path: Path) => void;
}

const LINE = 24;
const TINT: Record<PageColour, { line: Colour; strong: Colour; margin: Colour }> = {
  white: { line: '#d3deea', strong: '#b3c4d8', margin: '#efb8b4' },
  cream: { line: '#dcd6c0', strong: '#c5bc9d', margin: '#e6b3a4' },
  dark: { line: '#383b42', strong: '#50555f', margin: '#6d4340' },
};

export function templateLines(template: PageTemplate, colour: PageColour, width: number, height: number, from = 0, to = height): Lines[] {
  const tint = TINT[colour];
  // Only the part asked for: an endless page can be very long.
  const rows = (gap: number, first: number, last: number, draw: (y: number) => void) => {
    for (let y = first + Math.max(0, Math.ceil((from - 1 - first) / gap)) * gap; y <= Math.min(last, to + 1); y += gap) draw(y);
  };
  const across = (p: Path, y: number, a = 0, b = width) => {
    p.moveTo(a, y);
    p.lineTo(b, y);
  };
  const down = (p: Path, x: number, a = 0, b = height) => {
    p.moveTo(x, Math.max(a, from - 1));
    p.lineTo(x, Math.min(b, to + 1));
  };
  switch (template) {
    case 'blank':
      return [];
    case 'ruled':
      return [
        { colour: tint.line, width: 0.8, build: (p) => rows(LINE, 72, height - 24, (y) => across(p, y)) },
        { colour: tint.margin, width: 0.8, build: (p) => down(p, 54) },
      ];
    case 'grid':
      return [{
        colour: tint.line, width: 0.6,
        build: (p) => {
          rows(18, 18, height - 1, (y) => across(p, y));
          for (let x = 18; x < width; x += 18) down(p, x);
        },
      }];
    case 'dotted':
      return [{
        colour: tint.strong, width: 0, filled: true,
        build: (p) => rows(18, 18, height - 1, (y) => {
          for (let x = 18; x < width; x += 18) dot(p, x, y, 0.8);
        }),
      }];
    case 'cornell': {
      const foot = height - 150;
      return [
        { colour: tint.line, width: 0.8, build: (p) => rows(LINE, 96, foot - 8, (y) => across(p, y, 170, width - 24)) },
        {
          colour: tint.strong, width: 1.2,
          build: (p) => {
            across(p, 64, 24, width - 24);
            down(p, 158, 64, foot);
            across(p, foot, 24, width - 24);
          },
        },
      ];
    }
    case 'maths':
      return [
        {
          colour: tint.line, width: 0.4,
          build: (p) => {
            rows(9, 9, height - 1, (y) => across(p, y));
            for (let x = 9; x < width; x += 9) down(p, x);
          },
        },
        {
          colour: tint.strong, width: 0.7,
          build: (p) => {
            rows(45, 45, height - 1, (y) => across(p, y));
            for (let x = 45; x < width; x += 45) down(p, x);
          },
        },
      ];
  }
}
