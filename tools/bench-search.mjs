// Measures search on a large invented library, in a real browser. Start the dev server first, then:
//   node tools/bench-search.mjs http://localhost:5173
import { chromium } from '@playwright/test';

const [base = 'http://localhost:5173', items = '2000', pages = '20000'] = process.argv.slice(2);
const browser = await chromium.launch();
const page = await browser.newPage();
await page.goto(`${base}/app/`);
await page.getByRole('textbox').first().fill('COMPX203');
await page.getByRole('button', { name: /^Start/ }).click();
await page.getByRole('heading', { level: 1, name: 'COMPX203' }).waitFor();

const made = await page.evaluate(async ([ITEMS, PAGES]) => {
  const { db } = window.uninoteDev;
  const store = await import('/app/src/features/search/text/store.ts');
  // The same library every time. Word use follows Zipf's law, as real text does.
  let seed = 7;
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const syllables = 'ba ce di fo gu ha je ki lo mu na pe qui ro su ta ve wi xo yu zan bren clor dris flem grun'.split(' ');
  const words = [...new Set(Array.from({ length: 60000 }, () => Array.from({ length: 2 + Math.floor(random() * 3) }, () => syllables[Math.floor(random() * syllables.length)]).join('')))].slice(0, 40000);
  const word = () => words[Math.min(words.length - 1, Math.floor(words.length ** random()) - 1)];
  const text = () => Array.from({ length: 120 + Math.floor(random() * 160) }, (_, i) => word() + (i % 14 === 13 ? '.\n' : '')).join(' ');
  const [paper] = await db.papers.list();
  const papers = [paper.id];
  for (let i = 0; i < 7; i++) papers.push((await db.papers.create({ name: `PAPER${i}` })).id);
  const each = PAGES / ITEMS;
  let letters = 0;
  for (let from = 0; from < ITEMS; from += 100) {
    const list = Array.from({ length: Math.min(100, ITEMS - from) }, (_, i) => ({ id: (from + i).toString(16).padStart(64, '0'), title: `${word()} ${word()} ${from + i}`, at: from + i }));
    const entries = [];
    for (const f of list) {
      const body = Array.from({ length: each }, text);
      if (f.at === ITEMS - 3) body[each - 2] += ' zeugmatic hippocampus here.';
      letters += body.reduce((n, p) => n + p.length, 0);
      const meta = { version: store.TEXT_VERSION, state: 'done', unit: 'page', done: each, total: each, attempts: 0 };
      for (let c = 0; c * store.CHUNK < each; c++) entries.push(['text', `${f.id}/${c}`, body.slice(c * store.CHUNK, (c + 1) * store.CHUNK)]);
      entries.push(['text', f.id, meta]);
    }
    await db.local.setMany(entries);
    await db.write(async (tx) => {
      for (const f of list) {
        await tx.files.create({ id: f.id, name: `${f.title}.pdf`, size: 1, mime: 'application/pdf' });
        await tx.items.create({ paperId: papers[f.at % 8], type: 'file', title: f.title, fileId: f.id, week: 1 + (f.at % 12) });
      }
    });
  }
  return { letters, common: words[2], middling: words[900], rare: words[20000] };
}, [Number(items), Number(pages)]);
console.log(`${items} items, ${pages} pages, ${(made.letters / 1e6).toFixed(0)} MB of text`);

const status = () => page.evaluate(async () => (await import('/app/src/features/search/client.ts')).ask({ type: 'status' }));
/** A new visit, with a search as soon as the page is there. */
const visit = async () => {
  await page.reload();
  return page.evaluate(async () => {
    const { ask } = await import('/app/src/features/search/client.ts');
    const from = performance.now();
    await ask({ type: 'find', query: 'zeugmatic', paperId: null, limit: 10 });
    return performance.now() - from;
  });
};
let from = Date.now();
await page.reload();
await page.evaluate(async () => (await import('/app/src/features/search/client.ts')).warmUp());
for (let s = await status(); s.busy || s.pages < Number(pages); s = await status()) {
  if (Date.now() - from > 90_000) throw new Error(`Still indexing: ${JSON.stringify(s)}`);
  await page.waitForTimeout(100);
}
console.log(`Indexed from nothing in ${((Date.now() - from) / 1000).toFixed(1)} s`);
const saved = await page.evaluate(async () => {
  const { db } = window.uninoteDev;
  for (let i = 0; i < 100; i++) {
    const s = await db.local.get('search', 'index');
    if (s?.pageNumber.length) return { bytes: s.words.length + s.starts.byteLength + s.postings.byteLength + s.pageSource.byteLength * 3 + JSON.stringify(s.sources).length, words: s.starts.length - 1 };
    await new Promise((r) => setTimeout(r, 200));
  }
});
console.log(`Kept on disk: ${(saved.bytes / 1e6).toFixed(1)} MB, ${saved.words} different words`);
const first = [];
for (let i = 0; i < 3; i++) first.push(await visit());
console.log(`First search after opening the app: ${Math.round(first.sort((a, b) => a - b)[1])} ms`);

const times = await page.evaluate(async (w) => {
  const { ask } = await import('/app/src/features/search/client.ts');
  const run = async (label, request, wants) => {
    const all = [];
    let found;
    for (let i = 0; i < 25; i++) {
      const at = performance.now();
      found = await ask(request);
      all.push(performance.now() - at);
    }
    all.sort((a, b) => a - b);
    if (wants && !JSON.stringify(found).includes(wants)) throw new Error(`${label} did not find ${wants}`);
    return `${label}: middle ${all[12].toFixed(1)} ms, slowest of 25 ${all[24].toFixed(1)} ms`;
  };
  const find = (query) => ({ type: 'find', query, paperId: null, limit: 10 });
  return [
    await run('A rare word', find('zeugmatic'), 'zeugmatic'),
    await run('With a typing mistake', find('hipocampus'), 'hippocampus'),
    await run('One of the most common words', find(w.common)),
    await run('Three words', find(`${w.common} ${w.middling} ${w.rare.slice(0, 5)}`)),
    await run('Two letters typed', find('ba')),
    await run('A question (findPassages)', { type: 'passages', query: `what does the ${w.middling} do to the ${w.rare} and the zeugmatic hippocampus`, limit: 8 }, 'zeugmatic'),
  ];
}, made);
console.log(times.join('\n'));
const change = await page.evaluate(async () => {
  const { ask } = await import('/app/src/features/search/client.ts');
  const { db } = window.uninoteDev;
  const [paper] = await db.papers.list();
  const at = performance.now();
  const note = await db.notes.create({ title: 'Fresh', body: 'a brandnewword arrives', paperId: paper.id });
  await db.items.create({ paperId: paper.id, type: 'note', kind: 'note', title: 'Fresh', noteId: note.id });
  while (!(await ask({ type: 'find', query: 'brandnewword', paperId: null, limit: 5 })).items.length) {
    if (performance.now() - at > 10_000) throw new Error('A new note is not found');
    await new Promise((r) => setTimeout(r, 20));
  }
  return performance.now() - at;
});
console.log(`A new note can be found after ${Math.round(change)} ms`);
await browser.close();
