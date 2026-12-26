import { newLibrary } from '@uninote/core';
import 'fake-indexeddb/auto';
import { describe, expect, it, vi } from 'vitest';

vi.mock('electron', () => ({}));
const { Keys } = await import('../src/keys');

const make = () => {
  const kept = new Map<string, string>();
  const keys = new Keys((name) => ({
    read: async () => kept.get(name) ?? null,
    save: async (next: string | null) => (next === null ? kept.delete(name) : !!kept.set(name, next)),
  }) as never);
  return { kept, keys };
};
const works = async () => true;

describe('keys of each library', () => {
  it('keeps them apart', async () => {
    const { keys } = make();
    await keys.save('uninote', 'gemini', 'hers', works);
    expect(await keys.read('uninote-abcd1234', 'gemini')).toBeNull();
    expect(await keys.read('uninote', 'claude')).toBeNull();
    await keys.remove('uninote-abcd1234', 'gemini');
    expect(await keys.read('uninote', 'gemini')).toBe('hers');
  });

  it('takes the names that libraries really get, and no others', async () => {
    const { keys } = make();
    expect(keys.name(await newLibrary(null), 'claude')).toMatch(/^claude-key-uninote-/);
    for (const name of ['', '..', '../uninote', 'uninote/x', 'uninote\\x', 'uninote-ABCD1234', 'uninote-abcd1234\n', 'uninote-abcd12345', null, ['uninote']]) {
      expect(() => keys.name(name, 'gemini')).toThrow();
    }
    expect(() => keys.name('uninote', 'google-sign-in')).toThrow();
  });

  it('does not keep a key that was removed while it was being tried, or that does not work', async () => {
    const { kept, keys } = make();
    await keys.save('uninote', 'gemini', 'late', async () => {
      await keys.remove('uninote', 'gemini');
      return true;
    });
    await keys.save('uninote', 'gemini', 'wrong', async () => false);
    expect(kept.size).toBe(0);
  });
});
