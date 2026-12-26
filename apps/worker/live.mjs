// What the live website needs, and the checks that stop it from going out without. Used by publish.mjs.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';

/** Kept by Cloudflare only. They are typed into Wrangler by the owner, and never into a file or a chat. */
export const SECRETS = ['GOOGLE_CLIENT_SECRET', 'AUTH_KEYS'];

/** wrangler.jsonc has comments on lines of their own, or after a value. No text in it holds two slashes after a space. */
export const readJsonc = (text) => JSON.parse(text.replace(/(^|\s)\/\/.*$/gm, '$1'));

/** The settings for the live website: the ones for this computer, with what live.json adds. */
export function liveConfig(base, live, open) {
  const { $schema: _, dev: _dev, build: _build, ...rest } = base;
  return {
    ...rest,
    // Without this, every new version would remove AI_OFF and SHARE_OFF when they were set in the dashboard.
    keep_vars: true,
    kv_namespaces: [{ binding: 'SHARES', id: live.sharesId }],
    ...(live.ai ? { ai: { binding: 'AI' } } : {}),
    vars: { PUBLIC_ORIGIN: live.origin, GOOGLE_CLIENT_ID: live.googleClientId, GOOGLE_DESKTOP_CLIENT_ID: live.googleDesktopClientId },
    ...(open ? { routes: [{ pattern: new URL(live.origin).hostname, custom_domain: true }] } : {}),
  };
}

const GOOGLE = /^\d+-[a-z0-9]+\.apps\.googleusercontent\.com$/;
/** What the owner still has to fill in, in words that say where it comes from. */
export function missingValues(live) {
  const wrong = [];
  const need = (name, ok, where) => {
    if (live[name] === null || live[name] === undefined) wrong.push(`live.json: ${name} is not filled in. ${where}`);
    else if (!ok(live[name])) wrong.push(`live.json: ${name} does not look right. ${where}`);
  };
  need('origin', (v) => v === 'https://uninote.cashroy.uk', 'It is https://uninote.cashroy.uk. Everyone\'s notes belong to that address, so it can never change.');
  need('sharesId', (v) => /^[0-9a-f]{32}$/.test(v), 'It is the id that `npx wrangler kv namespace create SHARES` prints.');
  need('googleClientId', (v) => GOOGLE.test(v), 'It is the ID of the client "UniNote web" at Google (plan/SETUP.md, section 1).');
  need('googleDesktopClientId', (v) => GOOGLE.test(v) && v !== live.googleClientId, 'It is the ID of the client "UniNote desktop" at Google (plan/SETUP.md, section 1). It is not the same as the one for the website.');
  need('ai', (v) => typeof v === 'boolean', 'It is true for the built-in AI, or false to go without.');
  // A secret in this file would end up in the public repository.
  for (const [name, value] of Object.entries(live)) if (/^GOCSPX-|^k\d+:/.test(String(value))) wrong.push(`live.json: ${name} holds a secret. Take it out, and make a new one: this file is public.`);
  return wrong;
}

/** Things that must never be otherwise, whoever edits the settings. */
export function wrongInConfig(config) {
  const wrong = [];
  const seen = config.observability ?? {};
  if (seen.enabled !== false || seen.logs?.enabled !== false || seen.traces?.enabled !== false) wrong.push('Logs and traces must be off, all three: they would record what people share, and Moodle links.');
  if (config.logpush || config.tail_consumers?.length) wrong.push('Nothing may send logs elsewhere (logpush, tail_consumers).');
  if (config.workers_dev !== false || config.preview_urls !== false) wrong.push('workers_dev and preview_urls must be false, or the website gets other addresses too.');
  if (config.vars?.FAKE_GOOGLE_URL || config.vars?.FAKE_AI) wrong.push('The pretend Google and AI are for this computer only.');
  if (config.kv_namespaces?.some((n) => !n.id)) wrong.push('SHARES has no id. Wrangler would make a new, empty store.');
  return wrong;
}

const all = (dir, at = '') => readdirSync(path.join(dir, at), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? all(dir, `${at}${e.name}/`) : [`${at}${e.name}`]));

/** Looks at the files that would go out. */
export function wrongInFiles(dir, version) {
  const wrong = [];
  const text = (file) => (existsSync(path.join(dir, file)) ? readFileSync(path.join(dir, file), 'utf8') : '');
  if (!/^\d+\.\d+\.\d+$/.test(version)) wrong.push(`The version is ${version}. Give it a real one: node tools/version.mjs 2.0.0`);
  if (/^Disallow: \/$/m.test(text('robots.txt')) || !text('index.html') || /class="draft"|Owner to decide/.test(text('index.html') + text('privacy/index.html') + text('terms/index.html'))) wrong.push('This is the draft of the website, not the public one.');
  for (const file of ['404.html', '_headers', 'app/index.html', 'app/sw.js', 'app/manifest.webmanifest', 'app/licences.txt']) if (!text(file)) wrong.push(`${file} is missing.`);
  if (!text('app/models/LICENCES.txt')) wrong.push('The speech models are missing. Run npm run models.');
  const files = all(dir);
  if (files.length > 20_000) wrong.push(`There are ${files.length} files. Cloudflare takes 20,000.`);
  for (const file of files) if (statSync(path.join(dir, file)).size > 25 * 1024 * 1024) wrong.push(`${file} is larger than the 25 MB that Cloudflare takes.`);
  return wrong;
}

export const missingSecrets = (names) => SECRETS.filter((s) => !names.includes(s)).map((s) => `Cloudflare does not have ${s} yet. Run: npm run live -- --secret=${s}`);
