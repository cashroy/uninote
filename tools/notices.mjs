// Writes apps/web/dist/licences.txt: the licence of everything that comes with the app. Part of every web build.
// It follows the dependencies of the web app and the desktop app, so a new package is in it by itself. It fails when
// one has no licence that we know, because then somebody has to look.
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const read = (file) => JSON.parse(readFileSync(file, 'utf8'));
/** Tools of the desktop app that end up inside it, although they are listed as for development. */
const DESKTOP = ['@anthropic-ai/sdk', 'electron-updater'];
const MUST = ['ts-fsrs', '@open-spaced-repetition/srs-kit', 'mediabunny', 'onnxruntime-web', '@noble/hashes', 'react', 'pdfjs-dist', ...DESKTOP];

const MIT = `Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.`;

const ISC = `Permission to use, copy, modify, and/or distribute this software for any purpose with or without fee is hereby granted, provided that the above copyright notice and this permission notice appear in all copies.

THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES WITH REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR ANY SPECIAL, DIRECT, INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN AN ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF OR IN CONNECTION WITH THE USE OR PERFORMANCE OF THIS SOFTWARE.`;

/** The way Node looks for a package: beside the one that asks, then in each folder above. */
function find(name, from) {
  for (let dir = from; ; dir = path.dirname(dir)) {
    const at = path.join(dir, 'node_modules', name);
    if (existsSync(path.join(at, 'package.json'))) return at;
    if (path.dirname(dir) === dir) return null;
  }
}
const found = new Map();
function visit(name, from, optional = false) {
  const at = find(name, from);
  if (!at) {
    if (optional) return;
    throw new Error(`${name} is not installed. Run npm ci.`);
  }
  const pkg = read(path.join(at, 'package.json'));
  if (name.startsWith('@uninote/')) follow(pkg, at);
  else if (!name.startsWith('@types/') && !found.has(`${pkg.name} ${pkg.version}`)) {
    found.set(`${pkg.name} ${pkg.version}`, { pkg, at });
    follow(pkg, at);
  }
}
const done = new Set();
function follow(pkg, at) {
  if (done.has(at)) return;
  done.add(at);
  for (const name of Object.keys(pkg.dependencies ?? {})) visit(name, at);
}
follow(read(path.join(root, 'apps/web/package.json')), path.join(root, 'apps/web'));
for (const name of DESKTOP) visit(name, path.join(root, 'apps/desktop'));

const problems = [];
const person = (who) => (typeof who === 'string' ? who.replace(/\s*[<(].*$/, '') : who?.name);
function notice({ pkg, at }) {
  const licence = typeof pkg.license === 'string' ? pkg.license : pkg.license?.type ?? pkg.licenses?.map((l) => l.type).join(' or ');
  const files = readdirSync(at).filter((f) => /^(licen[cs]e|copying|notice|third.?party)/i.test(f) && !/\.(js|ts|html)$/i.test(f)).sort();
  const texts = files.map((f) => readFileSync(path.join(at, f), 'utf8').replace(/\r\n?/g, '\n').trim());
  if (!texts.length) {
    const owner = pkg.name === 'onnxruntime-web' || pkg.name === 'onnxruntime-common' ? 'Microsoft Corporation' : person(pkg.author) ?? `the authors of ${pkg.name}`;
    if (licence === 'ISC') texts.push(`ISC License\n\nCopyright (c) ${owner}\n\n${ISC}`);
    else if (licence === 'MIT') texts.push(`MIT License\n\nCopyright (c) ${owner}\n\n${MIT}`);
    else problems.push(`${pkg.name} ${pkg.version} (${licence ?? 'no licence'}) has no licence text`);
  }
  const home = (typeof pkg.repository === 'string' ? pkg.repository : pkg.repository?.url)?.replace(/^git\+/, '').replace(/^git:/, 'https:').replace(/\.git$/, '') ?? pkg.homepage;
  return `${pkg.name} ${pkg.version}\nLicence: ${licence ?? 'see below'}${home ? `\nSource: ${home}` : ''}\n\n${texts.join('\n\n')}`;
}

const list = [...found.values()].sort((a, b) => a.pkg.name.localeCompare(b.pkg.name));
const parts = list.map(notice);
for (const name of MUST) if (!list.some((f) => f.pkg.name === name)) problems.push(`${name} should be in the list`);
if (problems.length) {
  console.error(`Licences:\n${problems.join('\n')}`);
  process.exit(1);
}
const models = read(path.join(root, 'apps/web/src/features/recorder/transcribe/models.json'));
parts.push(...Object.values(models.models).map((m) => `${m.name}, speech model\nSource: https://huggingface.co/${m.source}\n${m.copyright}`), models.licence);
parts.push(`LT Superior, font by LyonsType\nLicence: SIL Open Font License 1.1\n\n${readFileSync(path.join(root, 'packages/ui/src/fonts/OFL.txt'), 'utf8').replace(/\r\n?/g, '\n').trim()}`);
const out = path.join(root, 'apps/web/dist/licences.txt');
writeFileSync(out, `UniNote is made with the work of many people. These are their licences.\n\n${parts.join(`\n\n${'-'.repeat(72)}\n\n`)}\n`);
console.log(`Licences: ${list.length} packages, ${Math.round(readFileSync(out).length / 1024)} KB`);
