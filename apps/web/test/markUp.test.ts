import { toPdf } from '@uninote/ink';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { expect, it } from 'vitest';
import { makePdf } from '../../../e2e/samples';
import { CannotMarkUp, markUp } from '../src/features/ink/markUp';

const open = async (blob: Blob) => getDocument({ data: new Uint8Array(await blob.arrayBuffer()), verbosity: 0 }).promise;
/** Where each piece of text is, in points from the top left of the page as it is shown. */
async function words(blob: Blob, n: number) {
  const page = await (await open(blob)).getPage(n);
  const view = page.getViewport({ scale: 1 });
  const { items } = await page.getTextContent();
  return items.flatMap((i) => ('str' in i && i.str.trim() ? [{ text: i.str, at: view.convertToViewportPoint(i.transform[4], i.transform[5]).map(Math.round), size: [Math.round(view.width), Math.round(view.height)] }] : []));
}

const box = { x: 100, y: 150, width: 80, height: 20 };
const inkFor = (width: number, height: number) =>
  toPdf([{ page: { width, height, template: 'blank', colour: 'white', turned: 0 }, elements: [], clear: true, words: [{ text: 'zeugma', box }] }], { title: '' });

for (const extra of ['', '/Rotate 90', '/Rotate 180', '/Rotate 270', '/CropBox [40 60 500 700]', '/CropBox [40 60 500 700] /Rotate 90', '/CropBox [-20 -20 500 900] /Rotate 270', '/UserUnit 2', '/UserUnit 2 /Rotate 180']) {
  it(`puts ink where it was written on a page with ${extra || 'nothing special'}`, async () => {
    const original = new Blob([new Uint8Array(makePdf([['Graphs', 'A line'], ['Second']], { pageExtra: extra }))]);
    const { width, height } = (await (await open(original)).getPage(1)).getViewport({ scale: 1 });
    const before = await words(original, 1);
    const made = await markUp(original, await inkFor(width, height), [{ original: 1, ink: 0, turned: 0, width }, { original: 2, ink: null, turned: 0, width }], 'Marked');
    const after = await words(made, 1);
    // What was there stays exactly where it was, and can still be selected.
    expect(after.filter((w) => w.text !== 'zeugma')).toEqual(before);
    expect(after.find((w) => w.text === 'zeugma')?.at).toEqual([100, 167]);
    expect(await words(made, 2)).toEqual(await words(original, 2));
  });
}

it('adds own pages between and turns pages', async () => {
  const original = new Blob([new Uint8Array(makePdf([['One'], ['Two']]))]);
  const own = { width: 595, height: 842, template: 'ruled', colour: 'white', turned: 0 } as const;
  const ink = await toPdf([{ page: own, elements: [], words: [{ text: 'mine', box }] }, { page: own, elements: [], words: [{ text: 'last', box }] }], { title: '' });
  const made = await markUp(original, ink, [
    { original: 1, ink: null, turned: 90, width: 595 }, { original: null, ink: 0, turned: 0, width: 595 }, { original: 2, ink: null, turned: 0, width: 595 }, { original: null, ink: 1, turned: 0, width: 595 },
  ], '');
  expect((await open(made)).numPages).toBe(4);
  const all = await Promise.all([1, 2, 3, 4].map((n) => words(made, n)));
  expect(all.map((w) => w[0]!.text)).toEqual(['One', 'mine', 'Two', 'last']);
  expect(all[0]![0]!.size).toEqual([842, 595]);
});

it('says so when a file cannot be added to', async () => {
  await expect(markUp(new Blob(['nonsense']), await inkFor(595, 842), [], '')).rejects.toThrow(CannotMarkUp);
});
