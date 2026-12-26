// Runs every check at once and reports them together. `npm run check`.
import { spawn } from 'node:child_process';

const jobs = {
  'types': 'npx tsc -p tsconfig.json --noEmit',
  'types (worker)': 'npx tsc -p apps/worker/tsconfig.json --noEmit',
  'lint': 'npm run --silent lint',
  'unit tests': 'npm run --silent test',
  'builds': 'npm run --silent build',
};

const run = ([name, command]) =>
  new Promise((resolve) => {
    const started = Date.now();
    let output = '';
    const child = spawn(command, { shell: true, env: { ...process.env, FORCE_COLOR: '0' } });
    child.stdout.on('data', (d) => (output += d));
    child.stderr.on('data', (d) => (output += d));
    child.on('close', (code) => {
      const seconds = ((Date.now() - started) / 1000).toFixed(1);
      console.log(`${code === 0 ? 'pass' : 'FAIL'}  ${name}  ${seconds}s`);
      resolve({ name, code, output });
    });
  });

const results = await Promise.all(Object.entries(jobs).map(run));
const failed = results.filter((r) => r.code !== 0);
for (const r of failed) console.log(`\n----- ${r.name} -----\n${r.output.trim()}`);
if (process.argv.includes('--verbose')) {
  for (const r of results.filter((r) => r.code === 0)) console.log(`\n----- ${r.name} -----\n${r.output.trim()}`);
}
process.exit(failed.length ? 1 : 0);
