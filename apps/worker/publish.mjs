// The only way to publish the website. By itself it changes nothing outside this computer:
//
//   npm run live                 builds everything, checks it, and does Wrangler's dry run
//   npm run live -- --upload     puts it on Cloudflare, without an address, so nobody can open it
//   npm run live -- --secret=NAME   asks for one secret, and gives it to Cloudflare
//   npm run live -- --open       the same as --upload, and opens https://uninote.cashroy.uk to everyone
//
// See plan/LAUNCH.md. The owner says yes to each of the last three, every time.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { liveConfig, missingSecrets, missingValues, readJsonc, SECRETS, wrongInConfig, wrongInFiles } from './live.mjs';

const at = (p) => fileURLToPath(new URL(p, import.meta.url));
const root = at('../../');
const json = (p) => JSON.parse(readFileSync(at(p), 'utf8'));
const args = process.argv.slice(2);
const upload = args.includes('--upload');
const open = args.includes('--open');
const secret = args.find((a) => a.startsWith('--secret='))?.slice(9);
const unknown = args.filter((a) => !['--upload', '--open'].includes(a) && !a.startsWith('--secret='));

function stop(why, list = []) {
  console.error(`\nStopped. Nothing was published.\n${why}\n${list.map((l) => `  - ${l}`).join('\n')}`);
  process.exit(1);
}
if (unknown.length || (upload && open) || (secret !== undefined && (upload || open))) stop('Use nothing, or one of --upload, --open and --secret=NAME.');
if (secret !== undefined && !SECRETS.includes(secret)) stop(`There are ${SECRETS.length} secrets: ${SECRETS.join(' and ')}.`);

const CONFIG = at('./wrangler.live.json');
process.on('exit', () => rmSync(CONFIG, { force: true }));
// By its own file and not through a shell, so that nothing in a value can be read as a command.
const wranglerBin = [at('../../node_modules/wrangler/bin/wrangler.js'), at('./node_modules/wrangler/bin/wrangler.js')].find((p) => existsSync(p));
const wrangler = (list, options = {}) => spawnSync(process.execPath, [wranglerBin, ...list, '--config', CONFIG], { cwd: at('.'), stdio: 'inherit', encoding: 'utf8', ...options });
const run = (script) => {
  console.log(`\n> npm run ${script}`);
  // One fixed line. Windows needs a shell for npm.
  if (spawnSync(`npm run --silent ${script}`, { cwd: root, stdio: 'inherit', shell: true }).status) stop(`npm run ${script} did not work.`);
};

const live = json('./live.json');
const base = readJsonc(readFileSync(at('./wrangler.jsonc'), 'utf8'));
const { version } = json('../web/package.json');
const missing = missingValues(live);

if (secret) {
  if (missing.length) stop('These come first:', missing);
  writeFileSync(CONFIG, JSON.stringify(liveConfig(base, live, false), null, 2));
  process.exit(wrangler(['secret', 'put', secret]).status ?? 1);
}

// Missing values stop an upload before anything is built. A check goes on, and lists them at the end.
if ((upload || open) && missing.length) stop('These come first:', missing);
if (upload || open) {
  const git = (...list) => spawnSync('git', list, { cwd: root, encoding: 'utf8' }).stdout.trim();
  if (git('status', '--porcelain')) stop('There are changes that are not committed. What is live should be something that can be found again.');
  console.log(`From commit ${git('rev-parse', '--short', 'HEAD')}`);
}

run('models');
run('build:launch -w @uninote/site');
run('build -w @uninote/web');
run('build -w @uninote/worker');

const config = liveConfig(base, live, open);
const wrong = [...wrongInFiles(at('./dist'), version), ...wrongInConfig({ ...config, kv_namespaces: live.sharesId ? config.kv_namespaces : [] })];
// A download link that leads nowhere must never go out.
const release = json('../site/release.json');
for (const file of [release?.windows, release?.mac]) {
  if (!file) continue;
  const answer = await fetch(file.url, { method: 'HEAD' }).catch(() => null);
  if (!answer?.ok) wrong.push(`The website would link to ${file.url}, which cannot be downloaded. Run npm run release -w @uninote/site again.`);
}
if (wrong.length) stop('This is wrong:', [...wrong, ...missing]);
console.log(`\nVersion ${version}. Downloads: ${release ? `version ${release.version}` : 'none, and the website says so'}. Built-in AI: ${live.ai ? 'on' : 'off'}.`);

// Stand-ins, so that the dry run works before the real values are there. They are never uploaded.
const trying = missing.length ? { ...live, sharesId: live.sharesId ?? '0'.repeat(32), googleClientId: live.googleClientId ?? 'missing', googleDesktopClientId: live.googleDesktopClientId ?? 'missing' } : live;
writeFileSync(CONFIG, JSON.stringify(liveConfig(base, trying, open), null, 2));
if (wrangler(['deploy', '--dry-run']).status) stop('Wrangler found a problem.');

if (missing.length) stop('What can be checked now is fine. These are still missing:', missing);
if (!upload && !open) {
  console.log('\nReady. Nothing was published. Next: plan/LAUNCH.md.');
  process.exit(0);
}
if (open) {
  const answer = wrangler(['secret', 'list', '--format', 'json'], { stdio: ['inherit', 'pipe', 'inherit'] });
  if (answer.status) stop('Cloudflare could not say which secrets it has. Run --upload first.');
  let names = [];
  try {
    names = JSON.parse(answer.stdout.slice(answer.stdout.indexOf('['))).map((s) => s.name);
  } catch {
    stop('Cloudflare\'s list of secrets could not be read.');
  }
  const without = missingSecrets(names);
  if (without.length) stop('These come first:', without);
}
if (wrangler(['deploy']).status) stop('Wrangler could not publish it. Read what it says above.');
console.log(open ? `\n${live.origin} is open to everyone. Now run: npm run live:look` : '\nUploaded. It has no address of its own.');
