import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { finishOfflineCopy, type OfflineParts } from '../src/app/offlineCopy';

describe('the first offline copy', () => {
  let saved = 0;
  let state: { active: object | null; waiting: null; installing: { postMessage: ReturnType<typeof vi.fn<(message: unknown) => void>> } } | undefined;
  let register: ReturnType<typeof vi.fn<() => Promise<void>>>;
  let ready = true;
  const parts = (): OfflineParts => ({ registration: async () => state, saved: async () => saved, register, ready: () => ready });
  beforeEach(() => {
    vi.useFakeTimers();
    [saved, ready] = [0, true];
    state = { active: null, waiting: null, installing: { postMessage: vi.fn() } };
    // The browser may never answer.
    register = vi.fn(() => new Promise<void>(() => undefined));
  });
  afterEach(() => vi.useRealTimers());
  const wait = (seconds: number) => vi.advanceTimersByTimeAsync(seconds * 1000);

  it('is left alone while files are being saved, however slowly', async () => {
    finishOfflineCopy(parts());
    for (let i = 0; i < 20; i++) {
      saved++;
      await wait(15);
    }
    expect(register).not.toHaveBeenCalled();
  });
  it('starts again when it got stuck, and a few times at most', async () => {
    finishOfflineCopy(parts());
    saved = 40;
    await wait(20);
    expect(register).not.toHaveBeenCalled();
    await wait(10);
    expect(state!.installing.postMessage).toHaveBeenCalledExactlyOnceWith('start-over');
    expect(register).toHaveBeenCalledOnce();
    await wait(3600);
    expect(register).toHaveBeenCalledTimes(3);
  });
  it('asks once more when the try that was stuck is gone', async () => {
    state!.installing.postMessage.mockImplementation(() => (state = undefined));
    finishOfflineCopy(parts());
    await wait(35);
    expect(register).toHaveBeenCalledTimes(2);
  });
  it('starts again when the browser gave up altogether', async () => {
    state = undefined;
    finishOfflineCopy(parts());
    await wait(30);
    expect(register).toHaveBeenCalledOnce();
  });
  it('never touches a copy that works', async () => {
    state!.active = {};
    finishOfflineCopy(parts());
    await wait(3600);
    expect(state!.installing.postMessage).not.toHaveBeenCalled();
    expect(register).not.toHaveBeenCalled();
  });
  it('waits while offline or in the background', async () => {
    ready = false;
    finishOfflineCopy(parts());
    await wait(600);
    expect(register).not.toHaveBeenCalled();
    ready = true;
    await wait(30);
    expect(register).toHaveBeenCalledOnce();
  });
});
