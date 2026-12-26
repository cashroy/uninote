// Gives every part of UniNote the same version:  node tools/version.mjs 2.0.1
// The installers, the update feed, the download links and Settings all take it from here. Then commit it.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const version = process.argv[2] ?? '';
if (!/^\d+\.\d+\.\d+$/.test(version) || Number(version.split('.')[0]) < 2) {
  console.error('Give a version such as 2.0.1. It must be 2 or higher, with nothing after it: anything else is not offered to people.');
  process.exit(1);
}
const at = (p) => fileURLToPath(new URL(`../${p}`, import.meta.url));
const places = ['', ...['apps', 'packages'].flatMap((dir) => readdirSync(at(dir), { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => `${dir}/${e.name}`))];
const change = (file, edit) => {
  const text = readFileSync(at(file), 'utf8');
  const data = JSON.parse(text);
  edit(data);
  writeFileSync(at(file), `${JSON.stringify(data, null, 2)}\n`);
};
for (const place of places) change(`${place ? `${place}/` : ''}package.json`, (pkg) => (pkg.version = version));
change('package-lock.json', (lock) => {
  lock.version = version;
  for (const place of places) if (lock.packages[place]) lock.packages[place].version = version;
});
console.log(`Version ${version} in ${places.length} places.`);
