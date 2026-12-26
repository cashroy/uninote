import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const read = vi.fn(async () => undefined);
let engine = 'builtin';
vi.mock('../src/features/ink/reading', () => ({ look: async () => ({ unread: 'new', strokes: [] }), worthReading: () => true, readPage: read }));
vi.mock('../src/features/ask/service', () => ({ aiService: () => ({ look: async () => ({ ok: true }), get: () => ({ engine, agreed: { builtin: 1, gemini: 1, claude: 1 } }) }) }));

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('navigator', { onLine: true });
  read.mockClear();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function leaveAPage() {
  const { autoRead } = await import('../src/features/ink/autoRead');
  const board = { current: 0 };
  const stop = autoRead({} as never, {} as never, { board } as never, () => [{ id: 'a' }, { id: 'b' }] as never);
  await vi.advanceTimersByTimeAsync(6000);
  board.current = 1;
  await vi.advanceTimersByTimeAsync(120_000);
  stop();
}

it('reads a page once the student has left it', async () => {
  engine = 'builtin';
  await leaveAPage();
  expect(read).toHaveBeenCalledTimes(1);
});
it('never spends money by itself with a Claude key', async () => {
  engine = 'claude';
  await leaveAPage();
  expect(read).not.toHaveBeenCalled();
});
