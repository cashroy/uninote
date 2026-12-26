// Runs every desktop test, a few at a time. `npm run e2e:desktop`, or with names: `node e2e/run.mjs import moodle`.
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ALL = ['persistence', 'sync', 'import', 'moodle', 'ai', 'updates', 'window', 'keys', 'ai-libraries', 'share'];
const names = process.argv.slice(2).length ? process.argv.slice(2) : ALL;
const queue = [...names];
let failed = 0;
const one = (name) => new Promise((done) => {
  let output = '';
  const child = spawn(process.execPath, [fileURLToPath(new URL(`${name}.mjs`, import.meta.url))]);
  const stop = setTimeout(() => child.kill(), 180_000);
  child.stdout.on('data', (d) => (output += d));
  child.stderr.on('data', (d) => (output += d));
  child.on('close', (code) => {
    clearTimeout(stop);
    if (code !== 0) failed++;
    console.log(`${code === 0 ? 'pass' : 'FAIL'}  ${name}\n${output.trim().replace(/^/gm, '      ')}`);
    done();
  });
});
await Promise.all(Array.from({ length: 3 }, async () => {
  while (queue.length) await one(queue.shift());
}));
process.exit(failed ? 1 : 0);
