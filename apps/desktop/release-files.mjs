// The files of a release, and whether they agree. Used after every build, and for the folder that goes on GitHub:
//   npm run release:check -- <folder>
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

/** The names version 1 and both websites look for. Never change them. */
export const namesFor = (version) => ({
  windows: [`UniNote-Setup-${version}.exe`, `UniNote-Setup-${version}.exe.blockmap`, `UniNote-Portable-${version}.exe`, 'latest.yml'],
  mac: [`UniNote-${version}-universal.dmg`, 'latest-mac.yml'],
});
/** What is needed to build an app that people get, from the values it would be built with. */
export function missingForRelease(version, env) {
  const wrong = [];
  if (!/^\d+\.\d+\.\d+$/.test(version) || Number(version.split('.')[0]) < 2) wrong.push(`The version is ${version}. Give it a real one: node tools/version.mjs 2.0.0`);
  if (!/^\d+-[a-z0-9]+\.apps\.googleusercontent\.com$/.test(env.GOOGLE_DESKTOP_CLIENT_ID ?? '')) wrong.push('GOOGLE_DESKTOP_CLIENT_ID is missing or does not look right. Without it nobody can sign in. See plan/SETUP.md, section 1, step 7.');
  if (!env.GOOGLE_DESKTOP_CLIENT_SECRET) wrong.push('GOOGLE_DESKTOP_CLIENT_SECRET is missing. Without it nobody can sign in. See plan/SETUP.md, section 1, step 7.');
  return wrong;
}

/** `kinds`: which halves should be there. */
export function wrongInRelease(folder, version, kinds) {
  const wrong = [];
  for (const kind of kinds) {
    const names = namesFor(version)[kind];
    const there = names.filter((name) => existsSync(path.join(folder, name)));
    for (const name of names) if (!there.includes(name)) wrong.push(`${name} is missing.`);
    const feed = names.at(-1);
    if (!there.includes(feed)) continue;
    const text = readFileSync(path.join(folder, feed), 'utf8');
    const says = /^version: ['"]?([^'"\s]+)/m.exec(text)?.[1];
    if (says !== version) wrong.push(`${feed} says version ${says}, not ${version}.`);
    const files = [...text.matchAll(/- url: (\S+)\s+sha512: (\S+)\s+size: (\d+)/g)];
    if (!files.some(([, url]) => url === names[0])) wrong.push(`${feed} does not lead to ${names[0]}.`);
    for (const [, url, hash, size] of files) {
      const file = path.join(folder, url);
      if (!existsSync(file)) wrong.push(`${feed} leads to ${url}, which is not there.`);
      else {
        const bytes = readFileSync(file);
        if (bytes.length !== Number(size) || createHash('sha512').update(bytes).digest('base64') !== hash) wrong.push(`${url} is not the file that ${feed} describes. People's apps would refuse it.`);
      }
    }
  }
  for (const name of existsSync(folder) ? readdirSync(folder) : []) if (/trial/i.test(name)) wrong.push(`${name} is a trial copy. It must never go out.`);
  return wrong;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const { version } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));
  const folder = path.resolve(process.env.INIT_CWD ?? '.', process.argv[2] ?? 'release');
  const wrong = wrongInRelease(folder, version, ['windows', 'mac']);
  console.log(wrong.length ? `Not ready:\n${wrong.map((w) => `  - ${w}`).join('\n')}` : `All files of version ${version} are here, and they agree.`);
  process.exitCode = wrong.length ? 1 : 0;
}
