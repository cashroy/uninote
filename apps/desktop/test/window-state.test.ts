import { describe, expect, it } from 'vitest';
import { placeWindow } from '../src/window-state';

const ONE = { x: 0, y: 0, width: 1920, height: 1040 };
const LEFT = { x: -1600, y: 0, width: 1600, height: 860 };

describe('where the window opens', () => {
  it('goes back to where it was, on either screen', () => {
    for (const saved of [{ x: 100, y: 50, width: 900, height: 700, maximized: false }, { x: -1500, y: 20, width: 900, height: 700, maximized: true }]) expect(placeWindow(saved, [ONE, LEFT])).toEqual(saved);
  });
  it('comes back to the main screen when the other one is gone, or its top cannot be reached', () => {
    for (const at of [{ x: -1500, y: 20 }, { x: 100, y: -500 }, { x: 1900, y: 50 }, { x: 100, y: 1035 }]) {
      const placed = placeWindow({ ...at, width: 900, height: 700, maximized: false }, [ONE]);
      expect(placed).toEqual({ width: 900, height: 700, maximized: false });
    }
  });
  it('is never larger than the screen, or too small to use', () => {
    expect(placeWindow({ x: 0, y: 0, width: 4000, height: 3000 }, [ONE])).toMatchObject({ width: 1920, height: 1040 });
    expect(placeWindow({ x: 0, y: 0, width: 5, height: 5 }, [ONE])).toMatchObject({ width: 400, height: 560 });
  });
  it.each([null, 'x', {}, { width: 'a', height: 1 }, { width: NaN, height: 900 }])('starts at the usual size with %j', (saved) => {
    expect(placeWindow(saved, [ONE])).toEqual({ width: 1280, height: 860, maximized: false });
  });
});
