// Fails the build when the first load of /app/ passes the budget in plan/DESIGN.md, or when
// something meant for development ends up in it.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';

const LIMIT_KB = 200;
const dist = new URL('./dist/', import.meta.url);
const html = readFileSync(new URL('index.html', dist), 'utf8');
const files = [...new Set([...html.matchAll(/(?:src|href)="\/app\/([^"]+\.js)"/g)].map((m) => m[1]))];
const total = files.reduce((sum, f) => sum + gzipSync(readFileSync(new URL(f, dist))).length, 0) / 1024;
console.log(`First load: ${total.toFixed(0)} KB of ${LIMIT_KB} KB compressed JavaScript, in ${files.length} files`);
if (total > LIMIT_KB) {
  console.error('Over budget. Load screens and large libraries with import().');
  process.exit(1);
}
const all = readdirSync(new URL('assets/', dist));
if (!existsSync(new URL('sw.js', dist)) || all.some((f) => f.endsWith('.js') && readFileSync(new URL(`assets/${f}`, dist), 'utf8').includes('uninoteDev'))) {
  console.error('The build is missing its service worker or contains development tools.');
  process.exit(1);
}
