import { describe, expect, it } from 'vitest';
import app from '../src/index';

const assets: string[] = [];
const env = {
  ASSETS: {
    fetch: async (r: Request) => {
      assets.push(new URL(r.url).pathname);
      return new Response('<app>', { headers: { 'content-type': 'text/html' } });
    },
  },
} as never;
const get = (path: string, accept = 'text/html') => app.request(path, { headers: { accept } }, env);

describe('worker', () => {
  it('is healthy', async () => {
    const res = await get('/api/health');
    expect(await res.json()).toEqual({ ok: true });
    expect(res.headers.get('cache-control')).toBe('no-store');
  });
  it('answers unknown api paths with JSON, not the app', async () => {
    const res = await get('/api/nope');
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: 'not_found' });
  });
  it('opens the app for addresses inside it', async () => {
    expect(await (await get('/app/papers/abc')).text()).toBe('<app>');
    expect(assets).toEqual(['/app/']);
  });
  it('does not answer a missing script with a page', async () => {
    expect((await get('/app/assets/old.js', '*/*')).status).toBe(404);
  });
});
