// Gets the speech models for transcripts and puts them where the app is served from: `npm run models`.
//
// They come from their official pages at one fixed version, and every byte is checked against the hashes in
// apps/web/src/features/recorder/transcribe/models.json. They are cut into pieces because Cloudflare serves files
// of up to 25 MB. The result is ignored by git. Without it everything works except making transcripts, and the app says so.
//
// `npm run models -- --pin` writes new hashes after changing a version. Only do that on purpose.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const at = (p) => fileURLToPath(new URL(`../${p}`, import.meta.url));
const LIST = at('apps/web/src/features/recorder/transcribe/models.json');
const OUT = at('apps/web/public/models');
const pin = process.argv.includes('--pin');
const list = JSON.parse(readFileSync(LIST, 'utf8'));
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
const pieces = (size) => Array.from({ length: Math.ceil(size / list.piece) }, (_, n) => n);

async function prepare(model, file) {
  const dir = `${OUT}/${model.folder}`;
  const name = (n) => `${dir}/${file.name}.${n}`;
  if (!pin && file.hashes.every((h, n) => existsSync(name(n)) && statSync(name(n)).size <= list.piece && sha(readFileSync(name(n))) === h)) return 'already here';
  const answer = await fetch(`https://huggingface.co/${model.source}/resolve/${model.revision}/${file.path}`);
  if (!answer.ok) throw new Error(`${model.source} ${file.path}: ${answer.status}`);
  const bytes = Buffer.from(await answer.arrayBuffer());
  const cut = pieces(bytes.length).map((n) => bytes.subarray(n * list.piece, (n + 1) * list.piece));
  const hashes = cut.map(sha);
  if (pin) Object.assign(file, { size: bytes.length, hashes });
  else if (bytes.length !== file.size || hashes.join() !== file.hashes.join()) throw new Error(`${model.source} ${file.path} is not the file that was pinned. Nothing was written.`);
  mkdirSync(dir, { recursive: true });
  cut.forEach((part, n) => writeFileSync(name(n), part));
  return `${(bytes.length / 1e6).toFixed(1)} MB in ${cut.length}`;
}

await Promise.all(Object.values(list.models).flatMap((model) => model.files.map(async (file) => console.log(model.folder, file.name, await prepare(model, file)))));
writeFileSync(`${OUT}/LICENCES.txt`, `${Object.values(list.models).map((m) => `${m.name}\nhttps://huggingface.co/${m.source}\n${m.copyright}`).join('\n\n')}\n\n${list.licence}\n`);
if (pin) writeFileSync(LIST, `${JSON.stringify(list, null, 2)}\n`);
