import { readFileSync, writeFileSync } from 'node:fs';

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}
export interface WindowState extends Partial<Box> {
  width: number;
  height: number;
  maximized: boolean;
}

export const SMALLEST = { width: 400, height: 560 };
const USUAL: WindowState = { width: 1280, height: 860, maximized: false };

/**
 * Where to open the window: where it was, if that is still on a screen. A screen that was unplugged, or a smaller
 * one, must not leave the window somewhere it cannot be reached.
 */
export function placeWindow(saved: unknown, screens: readonly Box[]): WindowState {
  const { x, y, width, height, maximized } = (saved ?? {}) as Record<string, unknown>;
  const first = screens[0];
  const whole = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
  const fit = (size: { width: number; height: number }, screen: Box | undefined) => ({
    width: Math.round(Math.max(SMALLEST.width, Math.min(size.width, screen?.width ?? size.width))),
    height: Math.round(Math.max(SMALLEST.height, Math.min(size.height, screen?.height ?? size.height))),
  });
  if (!whole(width) || !whole(height)) return { ...USUAL, ...fit(USUAL, first) };
  const size = { width, height };
  // The top of the window is what it is moved by, so enough of that has to be on a screen.
  const screen = whole(x) && whole(y)
    ? screens.find((s) => y >= s.y - 8 && y < s.y + s.height - 40 && Math.min(x + width, s.x + s.width) - Math.max(x, s.x) >= 120)
    : undefined;
  return { ...fit(size, screen ?? first), ...(screen ? { x: Math.round(x as number), y: Math.round(y as number) } : {}), maximized: maximized === true };
}

export function readState(file: string): unknown {
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}
/** Not worth failing over: the worst that happens is a window in the usual place. */
export function saveState(file: string, state: WindowState) {
  try {
    writeFileSync(file, JSON.stringify(state));
  } catch {
    // The disk may be full.
  }
}
