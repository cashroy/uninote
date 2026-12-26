import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { type Live, liveConfig, missingSecrets, missingValues, readJsonc, wrongInConfig, wrongInFiles } from '../live.mjs';

const base = readJsonc(readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8'));
const web = '123456-abc123.apps.googleusercontent.com';
const full: Live = { origin: 'https://uninote.cashroy.uk', sharesId: 'a'.repeat(32), googleClientId: web, googleDesktopClientId: '123456-def456.apps.googleusercontent.com', ai: true };

describe('what is needed before the website can go out', () => {
  it('accepts the whole set, and names each thing that is missing', () => {
    expect(missingValues(full)).toEqual([]);
    const wrong = missingValues({ origin: 'https://uninote.cashroy.uk', sharesId: null, googleClientId: null, googleDesktopClientId: null, ai: true }).join('\n');
    for (const name of ['sharesId', 'googleClientId', 'googleDesktopClientId']) expect(wrong).toContain(`${name} is not filled in`);
  });
  it('refuses another address, a swapped client and a secret in a public file', () => {
    expect(missingValues({ ...full, origin: 'https://example.com' }).join()).toContain('can never change');
    expect(missingValues({ ...full, googleDesktopClientId: web }).join()).toContain('not the same');
    expect(missingValues({ ...full, googleClientId: 'GOCSPX-something' }).join()).toContain('holds a secret');
  });
  it('asks for the secrets that Cloudflare does not have', () => {
    expect(missingSecrets(['AUTH_KEYS'])).toHaveLength(1);
    expect(missingSecrets(['AUTH_KEYS', 'GOOGLE_CLIENT_SECRET'])).toEqual([]);
  });
});

describe('the settings of the live website', () => {
  it('has the right parts, and an address only when it is opened', () => {
    const quiet = liveConfig(base, full, false);
    expect(quiet).toMatchObject({ keep_vars: true, workers_dev: false, preview_urls: false, ai: { binding: 'AI' }, kv_namespaces: [{ binding: 'SHARES', id: full.sharesId }], vars: { PUBLIC_ORIGIN: full.origin } });
    expect(quiet).not.toHaveProperty('routes');
    expect(quiet).not.toHaveProperty('build');
    expect(quiet.migrations).toEqual(base.migrations);
    expect(liveConfig(base, full, true).routes).toEqual([{ pattern: 'uninote.cashroy.uk', custom_domain: true }]);
    expect(liveConfig(base, { ...full, ai: false }, false)).not.toHaveProperty('ai');
    expect(wrongInConfig(quiet)).toEqual([]);
  });
  it('never goes out with logs, traces, other addresses or pretend services', () => {
    const quiet = liveConfig(base, full, false);
    expect(wrongInConfig({ ...quiet, observability: { enabled: false, logs: { enabled: false } } }).join()).toContain('traces');
    expect(wrongInConfig({ ...quiet, workers_dev: true }).join()).toContain('workers_dev');
    expect(wrongInConfig({ ...quiet, vars: { FAKE_AI: '1' } }).join()).toContain('pretend');
    expect(wrongInConfig({ ...quiet, kv_namespaces: [{ binding: 'SHARES' }] }).join()).toContain('no id');
  });
  it('is not what `wrangler deploy` finds by itself', () => {
    expect(base.build).toEqual({ command: 'node guard.mjs' });
    expect(base).not.toHaveProperty('ai');
    expect(base).not.toHaveProperty('routes');
  });
});

describe('the files that go out', () => {
  let dir = '';
  afterEach(() => rmSync(dir, { recursive: true, force: true }));
  const make = (change: Record<string, string> = {}) => {
    dir = mkdtempSync(path.join(tmpdir(), 'uninote-live-'));
    const files: Record<string, string> = {
      'robots.txt': 'User-agent: *\nDisallow: /api/\n', 'index.html': '<p>UniNote</p>', '404.html': 'x', _headers: 'x', 'app/index.html': 'x', 'app/sw.js': 'x',
      'app/manifest.webmanifest': 'x', 'app/licences.txt': 'x', 'app/models/LICENCES.txt': 'x', ...change,
    };
    for (const [name, text] of Object.entries(files)) {
      mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
      writeFileSync(path.join(dir, name), text);
    }
    return dir;
  };
  it('are fine when they are the public website', () => expect(wrongInFiles(make(), '2.0.0')).toEqual([]));
  it('are refused as a draft, without speech models, too large, or with a version for development', () => {
    expect(wrongInFiles(make({ 'robots.txt': 'User-agent: *\nDisallow: /\n' }), '2.0.0').join()).toContain('draft');
    expect(wrongInFiles(make({ 'index.html': '<p class="draft">' }), '2.0.0').join()).toContain('draft');
    expect(wrongInFiles(make({ 'app/models/LICENCES.txt': '' }), '2.0.0').join()).toContain('npm run models');
    expect(wrongInFiles(make({ 'app/big.wasm': 'x'.repeat(25 * 1024 * 1024 + 1) }), '2.0.0').join()).toContain('app/big.wasm is larger');
    expect(wrongInFiles(make(), '2.0.0-dev.0').join()).toContain('tools/version.mjs');
  });
});
