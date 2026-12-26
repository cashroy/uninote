import { afterEach, expect, it, vi } from 'vitest';
import { Backdrop, type Under } from '../src/under';

const page = (id: string, seen = true, area = { x: 0, y: 0, width: 600, height: 800 }) => ({ id, width: 600, height: 800, seen: seen ? area : null });
const settle = () => new Promise((r) => setTimeout(r));
function setUp(render?: Under['render']) {
  const asked: { id: string; width: number; signal: AbortSignal }[] = [];
  const under: Under = {
    has: (id) => id !== 'own',
    render: render ?? ((id, area, scale, { signal }) => {
      asked.push({ id, width: area.width, signal });
      return Promise.resolve({ width: Math.round(area.width * scale), height: Math.round(area.height * scale) } as HTMLCanvasElement);
    }),
  };
  return { asked, backdrop: new Backdrop(under, () => undefined) };
}
afterEach(() => vi.restoreAllMocks());

it('draws what is on screen first, one at a time, and never the student\'s own pages', async () => {
  const { asked, backdrop } = setUp();
  const pages = [page('own'), page('b', false), page('a')];
  for (let i = 0; i < 4; i++) {
    backdrop.want(pages, 1, false);
    expect(asked.length).toBeLessThanOrEqual(i + 1);
    await settle();
  }
  expect(asked.map((a) => a.id)).toEqual(['a', 'b']);
});
it('lets go of pages that scroll away, so a long document does not fill the memory', async () => {
  const { backdrop } = setUp();
  let most = 0;
  for (let i = 0; i < 300; i++) {
    for (let again = 0; again < 4; again++) {
      backdrop.want([page(`${i}`), page(`${i + 1}`, false)], 4, false);
      await Promise.resolve();
      await Promise.resolve();
      most = Math.max(most, backdrop.pixels);
    }
  }
  // Two whole pages and one sharp part of what is on screen.
  expect(most).toBeLessThan(2 * 2_510_000 + 8_010_000);
  backdrop.close();
  expect(backdrop.pixels).toBe(0);
});
it('stops work on a page that has gone, waits with the sharp picture while the pencil is down, and gives up on a broken page', async () => {
  const { asked, backdrop } = setUp();
  backdrop.want([page('a')], 1, false);
  backdrop.want([page('z')], 1, false);
  expect(asked[0]!.signal.aborted).toBe(true);
  await settle();
  const part = { x: 0, y: 0, width: 150, height: 200 };
  backdrop.want([page('z', true, part)], 4, true);
  await settle();
  expect(asked).toHaveLength(2);
  backdrop.want([page('z', true, part)], 4, false);
  await settle();
  expect(asked[2]!.width).toBeLessThan(600);

  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  const render = vi.fn(() => Promise.reject(new Error('broken')));
  const bad = setUp(render).backdrop;
  for (let i = 0; i < 5; i++) {
    bad.want([page('a')], 1, false);
    await settle();
  }
  expect(render).toHaveBeenCalledTimes(2);
});
