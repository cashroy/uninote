import { createHash } from 'node:crypto';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
// @ts-expect-error plain JavaScript, shared with the build
import { pickRelease } from '../../site/release.mjs';
import { missingForRelease, namesFor, wrongInRelease } from '../release-files.mjs';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const read = (file: string) => readFileSync(path.join(root, file), 'utf8');

describe('a release', () => {
  let dir = '';
  afterEach(() => rmSync(dir, { recursive: true, force: true }));
  const make = (version = '2.0.0') => {
    dir = mkdtempSync(path.join(tmpdir(), 'uninote-release-'));
    for (const names of Object.values(namesFor(version))) {
      const [main, ...others] = names as [string, ...string[]];
      for (const name of [main, ...others]) writeFileSync(path.join(dir, name), name);
      const hash = createHash('sha512').update(main).digest('base64');
      writeFileSync(path.join(dir, names.at(-1)!), `version: ${version}\nfiles:\n  - url: ${main}\n    sha512: ${hash}\n    size: ${main.length}\npath: ${main}\nstagingPercentage: 10\n`);
    }
    return dir;
  };
  it('is ready when every file is there and the update feeds describe them', () => expect(wrongInRelease(make(), '2.0.0', ['windows', 'mac'])).toEqual([]));
  it('is not ready with a file missing, changed, of another version, or for trials', () => {
    make();
    rmSync(path.join(dir, 'UniNote-2.0.0-universal.dmg'));
    writeFileSync(path.join(dir, 'UniNote-Setup-2.0.0.exe'), 'another file');
    writeFileSync(path.join(dir, 'UniNote-Trial-Setup-2.0.0.exe'), '');
    const wrong = wrongInRelease(dir, '2.0.0', ['windows', 'mac']).join('\n');
    for (const words of ['UniNote-2.0.0-universal.dmg is missing', 'is not the file that latest.yml describes', 'is a trial copy']) expect(wrong).toContain(words);
    expect(wrongInRelease(dir, '2.0.1', ['windows']).join('\n')).toContain('latest.yml says version 2.0.0, not 2.0.1');
  });
  it('has files that both websites find', () => {
    const names = Object.values(namesFor('2.0.0')).flat();
    const found = pickRelease([{ tag_name: 'v2.0.0', html_url: '', assets: names.map((name) => ({ name, size: 1, browser_download_url: name })) }]);
    expect(found).toMatchObject({ version: '2.0.0', windows: { url: 'UniNote-Setup-2.0.0.exe' }, mac: { url: 'UniNote-2.0.0-universal.dmg' } });
    // What the version 1 website looks for.
    for (const [look, name] of [[/Setup.*\.exe$/i, 'UniNote-Setup-2.0.0.exe'], [/\.dmg$/i, 'UniNote-2.0.0-universal.dmg'], [/Portable.*\.exe$/i, 'UniNote-Portable-2.0.0.exe']] as const) expect(names.find((n) => look.test(n))).toBe(name);
  });
  it('is not built without what people need to sign in, or with a version for development', () => {
    expect(missingForRelease('2.0.0', { GOOGLE_DESKTOP_CLIENT_ID: '1-a.apps.googleusercontent.com', GOOGLE_DESKTOP_CLIENT_SECRET: 'x' })).toEqual([]);
    expect(missingForRelease('2.0.0-dev.0', {})).toHaveLength(3);
    expect(missingForRelease('1.19.0', { GOOGLE_DESKTOP_CLIENT_ID: '1-a.apps.googleusercontent.com', GOOGLE_DESKTOP_CLIENT_SECRET: 'x' })).toHaveLength(1);
  });
});

it('every part has the same version', () => {
  const version = (file: string) => (JSON.parse(read(file)) as { version: string }).version;
  const parts = ['apps', 'packages'].flatMap((dir) => readdirSync(path.join(root, dir), { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => `${dir}/${e.name}/package.json`));
  for (const part of [...parts, 'package-lock.json']) expect(`${part} ${version(part)}`).toBe(`${part} ${version('package.json')}`);
});

it('nothing on GitHub can publish a release by itself', () => {
  const files = readdirSync(path.join(root, '.github/workflows'));
  expect(files.sort()).toEqual(['checks.yml', 'release.yml']);
  for (const file of files) {
    // Without the comments, which say what it does not do.
    const text = read(`.github/workflows/${file}`).replace(/^\s*#.*$/gm, '');
    expect(text).toMatch(/^permissions:\n {2}contents: read$/m);
    expect(text).not.toMatch(/write|tags:|GH_TOKEN|GITHUB_TOKEN|gh release|--publish|wrangler/);
  }
  expect(read('.github/workflows/release.yml')).toMatch(/^on:\n {2}workflow_dispatch:\n\n/m);
  expect(read('apps/desktop/package.mjs').match(/publish: '[a-z]+'/g)).toEqual(["publish: 'never'", "publish: 'never'"]);
});
