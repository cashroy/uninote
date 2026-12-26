import { describe, expect, it } from 'vitest';
import app from '../src/index';

const assets: string[] = [];
const env = {
  ASSETS: {
    fetch: async (r: Request) => {
      assets.push(new URL(r.url).pathname);
      if (r.url.endsWith('/404')) return new Response('<lost>', { headers: { 'content-type': 'text/html' } });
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
  it('shows the page for lost visitors, and says it is a 404', async () => {
    const res = await get('/nothing-here');
    expect(res.status).toBe(404);
    expect(await res.text()).toBe('<lost>');
    expect(await (await get('/nothing.png', 'image/png')).text()).toBe('Not found');
  });
  it('keeps no logs or traces, which would hold links and what was shared', async () => {
    // The Worker's types have no Node in them, so it is named this way.
    const { readFileSync } = (await import('node:fs' as string)) as { readFileSync: (path: string, how: 'utf8') => string };
    const settings = readFileSync('apps/worker/wrangler.jsonc', 'utf8');
    expect(settings).toContain('"observability": { "enabled": false, "logs": { "enabled": false }, "traces": { "enabled": false } }');
    expect(settings).not.toMatch(/"(?:logpush|tail_consumers|streaming_tail_consumers)"/);
    expect(settings.match(/"observability"/g)).toHaveLength(1);
  });
  it('does not answer a missing script with a page', async () => {
    expect((await get('/app/assets/old.js', '*/*')).status).toBe(404);
  });
});
