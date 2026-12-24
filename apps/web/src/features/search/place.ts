import type { TextUnit } from './text/store';

/**
 * How a place in a document is written. A recording has no pages, so each of its pages is two minutes of it,
 * and the page number alone says when that is.
 */
export const PAGE_SECONDS = 120;
export const pageAt = (seconds: number) => Math.floor(Math.max(0, seconds) / PAGE_SECONDS) + 1;
export const startOfPage = (page: number) => (page - 1) * PAGE_SECONDS;

/** `4:05`, or `1:04:05` once there are hours. */
export function clockText(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const two = (n: number) => String(n).padStart(2, '0');
  const [h, m] = [Math.floor(s / 3600), Math.floor(s / 60) % 60];
  return h ? `${h}:${two(m)}:${two(s % 60)}` : `${m}:${two(s % 60)}`;
}

/** `slide 4`, or `from 1:24:00` in a recording. */
export const placeWords = (unit: TextUnit | string, page: number): string => (unit === 'time' ? `from ${clockText(startOfPage(page))}` : `${unit} ${page}`);
