// Brings over a made-up version 1 library: from the first screen, interrupted halfway, again, and from a chosen folder.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { count, crash, open, shot, test } from './app.mjs';

const MANY = 150;
function library(root) {
  const base = path.join(root, 'library/2026/Semester A/COMPX101');
  const put = (place, words) => {
    mkdirSync(path.dirname(path.join(root, place)), { recursive: true });
    writeFileSync(path.join(root, place), words);
    return path.join(root, place);
  };
  const doc = (id, category, name, words, more = {}) => ({ id, paperId: 'p1', category, fileName: name, absPath: put(`library/2026/Semester A/COMPX101/${category}/${name}`, words), textPath: null, summaries: [], uploadedAt: '2026-03-10T01:00:00.000Z', ...more });
  const docs = [
    doc('d1', 'Lecture Notes', 'Week 2 lecture.txt', 'A queue holds what is waiting.', { week: 2, summaries: [{ id: 'c1', mode: 'Flashcards (Q&A)', absPath: put('library/2026/Semester A/COMPX101/Lecture Notes/cards.md', '**Q:** What is a queue?\n**A:** A line') }] }),
    doc('d2', 'Notes', 'My note.md', '# My own words\n\nQueues are fair.', { isNote: true }),
    ...Array.from({ length: MANY }, (_, i) => doc(`m${i}`, 'Readings', `Reading ${i}.txt`, `Reading number ${i}. `.repeat(20_000))),
    { ...doc('gone', 'Readings', 'x.txt', 'x'), fileName: 'Lost.pdf', absPath: path.join(base, 'Readings/Lost.pdf') },
  ];
  put('settings.json', JSON.stringify({ theme: 'dark', githubToken: 'ghp_made_up_secret', geminiKey: 'made-up-gemini-secret' }));
  put('library.json', JSON.stringify({
    years: [{ id: 'y1', name: '2026', semesters: [{ id: 's1', name: 'Semester A', papers: [{ id: 'p1', code: 'COMPX101', name: 'Programming' }] }] }], docs,
    todos: [{ id: 'k1', text: 'Buy a pen', done: false }], timetable: { entries: [], termStart: '2026-03-02', termEnd: '2026-06-12', breaks: [] },
  }));
}
/** Every file with its bytes and times, to prove that nothing was touched. */
const print = (root) => readdirSync(root, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => path.join(e.parentPath, e.name)).sort()
  .map((f) => `${f} ${statSync(f).mtimeMs} ${createHash('sha256').update(readFileSync(f)).digest('hex')}`).join('\n');

await test('Import from version 1', async (folder, after) => {
  const old = path.join(folder, 'old', 'UniNote');
  mkdirSync(old, { recursive: true });
  library(old);
  const before = print(old);
  const data = path.join(folder, 'data');
  const env = { UNINOTE_V1_FOLDER: old };

  let { running, page } = await open(data, env);
  after(() => running.close());
  await page.getByRole('heading', { name: 'Your old library is on this computer' }).waitFor();
  await shot(page, 'import-1-welcome');
  await page.getByRole('button', { name: 'Bring it over' }).click();
  await page.getByRole('heading', { name: 'Your version 1 library' }).waitFor();
  await page.getByText('Lost.pdf').first().waitFor();
  await shot(page, 'import-2-preview');
  await page.getByRole('button', { name: 'Bring it all over' }).click();
  await page.getByRole('heading', { name: 'Bringing it over' }).waitFor();
  // Cut off in the middle, as if the computer lost power.
  await page.waitForFunction(() => Number(/(\d+) of \d+/.exec(document.body.innerText)?.[1]) >= 20, null, { polling: 'raf' });
  await crash(running);

  ({ running, page } = await open(data, env));
  const carry = page.getByRole('button', { name: 'Carry on' });
  await carry.click();
  await page.getByRole('heading', { name: 'Carry on bringing it over' }).waitFor();
  await carry.click();
  await page.getByRole('heading', { name: 'Your library is here' }).waitFor({ timeout: 60_000 });
  await page.getByText('Lost.pdf').waitFor();
  await shot(page, 'import-4-done');
  assert.doesNotMatch(await page.evaluate(async () => JSON.stringify(await window.uninote.v1.look())), /secret|token/i);
  await page.getByRole('button', { name: 'Start using UniNote' }).click();
  await page.getByRole('heading', { name: 'COMPX101' }).waitFor();
  await shot(page, 'import-5-paper');
  const all = async () => ({ papers: await count(page, 'papers'), items: await count(page, 'items'), cards: await count(page, 'cards'), tasks: await count(page, 'tasks') });
  const first = await all();
  assert.deepEqual({ papers: first.papers, cards: first.cards }, { papers: 1, cards: 1 });
  assert.ok(first.items >= MANY + 2, `items: ${first.items}`);

  // Again, from a folder that was chosen by hand. Nothing may come twice.
  const moved = path.join(folder, 'backup');
  await running.close();
  assert.equal(print(old), before, 'the version 1 library was changed');
  renameSync(path.join(folder, 'old'), moved);
  ({ running, page } = await open(data, env));
  await page.goto('app://uninote/app/import');
  await page.getByRole('heading', { name: 'Nothing found from version 1' }).waitFor();
  await shot(page, 'import-6-none');
  await running.evaluate(({ dialog }, at) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [at] });
  }, moved);
  await page.getByRole('button', { name: 'Choose a folder' }).click();
  await page.getByRole('button', { name: 'Bring it all over' }).click();
  await page.getByRole('heading', { name: 'Everything was here already' }).waitFor({ timeout: 60_000 });
  assert.deepEqual(await all(), first);
});
