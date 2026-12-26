import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { resolveFile, serve } from '../src/serve';

const root = mkdtempSync(path.join(tmpdir(), 'uninote-'));
writeFileSync(path.join(root, 'index.html'), 'the app');
const index = path.join(root, 'index.html');

describe('desktop file serving', () => {
  it('serves files, and the app for addresses inside it', () => {
    expect(resolveFile(root, 'app://uninote/app/assets/a.js')).toBe(path.join(root, 'assets', 'a.js'));
    for (const address of ['app://uninote/app/', 'app://uninote/app/papers/abc?x=1#y']) expect(resolveFile(root, address)).toBe(index);
  });

  it('never leaves the app folder or its own address', () => {
    const bad = [
      'app://uninote/app/..%2f..%2fsecret.txt', 'app://uninote/app/%2e%2e/%2e%2e/secret.txt', 'app://uninote/app/..%5c..%5csecret.txt',
      'app://uninote/etc/passwd.txt', 'app://other/app/index.html', 'file:///c:/x.txt', 'app://uninote/app/%00.js', 'app://uninote/app/%zz', 'nonsense',
    ];
    for (const address of bad) {
      const file = resolveFile(root, address);
      expect(file === null || file.startsWith(root + path.sep), address).toBe(true);
    }
    expect(resolveFile(root, 'app://other/app/index.html')).toBeNull();
  });

  it('sends the security policy, and 404 for a missing file', async () => {
    const page = await serve(root, { url: 'app://uninote/app/', method: 'GET' });
    expect(await page.text()).toBe('the app');
    expect(page.headers.get('content-security-policy')).toContain("default-src 'self'");
    expect((await serve(root, { url: 'app://uninote/app/gone.js', method: 'GET' })).status).toBe(404);
    expect((await serve(root, { url: 'app://uninote/app/', method: 'POST' })).status).toBe(405);
  });
});
