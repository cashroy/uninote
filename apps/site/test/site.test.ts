import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
// @ts-expect-error plain JavaScript, shared with the build
import { pickRelease } from '../release.mjs';
// @ts-expect-error plain JavaScript, shared with the build
import { downloads, home } from '../src/home.mjs';
// @ts-expect-error plain JavaScript, shared with the build
import { page } from '../src/layout.mjs';
// @ts-expect-error plain JavaScript, shared with the build
import { privacy } from '../src/privacy.mjs';
// @ts-expect-error plain JavaScript, shared with the build
import { terms } from '../src/terms.mjs';

const file = (name: string) => ({ name, size: 90_400_000, browser_download_url: `https://github.com/x/${name}` });
const release = (tag: string, extra = {}) => ({
  tag_name: tag, draft: false, prerelease: false, html_url: `https://github.com/x/${tag}`,
  assets: [file(`UniNote-Portable-${tag}.exe`), file(`UniNote-Setup-${tag}.exe.blockmap`), file(`UniNote-Setup-${tag}.exe`), file(`UniNote-${tag}.dmg`)],
  ...extra,
});

describe('downloads', () => {
  it('never offers version 1', () => {
    expect(pickRelease([release('v1.17.1'), release('v1.16.0')])).toBeNull();
    const html = downloads(null);
    expect(html).not.toMatch(/github\.com|\.exe|\.dmg/);
    expect(html).toContain('Coming with version 2');
  });
  it('ignores drafts and test versions', () => {
    expect(pickRelease([release('v2.1.0', { draft: true }), release('v2.0.1', { prerelease: true }), release('v2.0.0-beta.1')])).toBeNull();
  });
  it('picks the newest version 2 and the right files', () => {
    const found = pickRelease([release('v2.9.0'), release('v2.10.0'), release('v1.99.0')]);
    expect(found).toMatchObject({ version: '2.10.0', windows: { mb: 90 } });
    expect(found.windows.url).toMatch(/Setup-v2\.10\.0\.exe$/);
    expect(found.mac.url).toMatch(/\.dmg$/);
    expect(downloads(found)).toContain('Download for Windows, 90 MB');
  });
  it('says so when a release has no Mac file', () => {
    const r = release('v2.0.0');
    expect(downloads(pickRelease([{ ...r, assets: r.assets.slice(0, 3) }]))).toContain('Not in version 2.0.0');
  });
});

describe('words', () => {
  const context = { owner: { contact: null, operator: null, law: null }, release: null, wordmark: '' };
  const pages = [home(context), privacy(context), terms(context)].map((p: { body: string }) => p.body);
  it('has no emoji, exclamation marks or long dashes', () => {
    for (const body of pages) expect(body.replace(/<!--.*?-->/gs, '').replace(/<[^>]+>/g, '')).not.toMatch(/[!—–]|\p{Extended_Pictographic}/u);
  });
  it('marks what the owner must decide', () => {
    expect(pages[1]).toContain('Owner to decide');
    expect(privacy({ ...context, owner: { contact: 'a@example.com', operator: 'A', law: 'B' } }).body).not.toContain('Owner to decide');
  });
  it('has the real answers, in a form that Cloudflare leaves alone', () => {
    const owner = JSON.parse(readFileSync(new URL('../owner.json', import.meta.url), 'utf8')) as Record<string, string>;
    const real = [privacy({ ...context, owner }), terms({ ...context, owner })].map((p: { body: string }) => p.body);
    for (const body of real) {
      expect(body).not.toContain('Owner to decide');
      expect(body).toContain(`UniNote is run by ${owner.operator}.`);
      expect(body).toContain(`<!--email_off--><a href="mailto:${owner.contact}">${owner.contact}</a><!--/email_off-->`);
    }
    expect(real[1]).toContain(`the law of ${owner.law}`);
    expect(page({ path: '/privacy/', title: '', description: '', body: real[0] }, { css: '', js: '', policy: '', wordmark: '', launch: true })).not.toContain('Draft');
  });
  it('says what is sent and stored, now that the app does it', () => {
    for (const words of ['a picture of it is sent to the AI you chose', 'nothing goes until you agree', 'Your own Claude key', 'deleted after 90 days', 'We do not store who made a copy']) expect(pages[1]).toContain(words);
    expect(pages[2]).toContain('To report one');
  });
  it('calls handwriting a beta, and has the steps for Android', () => {
    expect(pages[0]).toMatch(/Write by hand <span class="beta">Beta/);
    expect(pages[0]).toContain('has not been tried with a real iPad');
    expect(pages[0]).toContain('id="android"');
  });
  it('makes the Google promises that verification looks for', () => {
    expect(pages[1]).toContain('Google API Services User Data Policy');
    expect(pages[1]).toContain('Limited Use');
    for (const scope of ['drive.file', 'drive.appdata']) expect(pages[1]).toContain(scope);
  });
});

it('installer files are what they claim to be', () => {
  const assets = new URL('../../desktop/assets/', import.meta.url);
  const ico = readFileSync(new URL('icon.ico', assets));
  expect(ico.readUInt32LE(0)).toBe(0x00010000);
  expect(ico.readUInt16LE(4)).toBe(9);
  const icns = readFileSync(new URL('icon.icns', assets));
  expect(icns.toString('ascii', 0, 4)).toBe('icns');
  expect(icns.readUInt32BE(4)).toBe(icns.length);
});
