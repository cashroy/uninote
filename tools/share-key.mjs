// For taking down a copy that someone reported. Prints the command that deletes it, and does nothing itself.
//   node tools/share-key.mjs "<the link>"
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

const code = /(?:^|#)([\w-]{22})$/.exec((process.argv[2] ?? '').trim())?.[1];
if (!code) {
  console.error('Give the whole link, in quotes. It ends in a # and 22 letters and numbers.');
  process.exit(1);
}
// The same as nameOf in apps/worker/src/share/index.ts. A test checks that they agree.
const name = `share:${createHash('sha256').update(`uninote-kept|${code}`).digest('hex')}`;
const { sharesId } = JSON.parse(readFileSync(new URL('../apps/worker/live.json', import.meta.url), 'utf8'));
if (!sharesId) console.error('apps/worker/live.json has no sharesId yet, so there is no live store to look in.');
const where = `"${name}" --namespace-id ${sharesId ?? 'MISSING'} --remote`;
console.log(`To look at it first:\n  npx wrangler kv key get ${where}\n\nTo delete it, for good:\n  npx wrangler kv key delete ${where}`);
