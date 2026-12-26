import { inkStamp, type NewElement, PageDoc, toPdf } from '@uninote/ink';
import { writePages } from '../../../packages/ink/src/sample';
import { expect, it } from 'vitest';
import { exportWords } from '../src/features/ink/exportWords';

const page = { width: 595, height: 842, turned: 0 as const };
const written = (more: NewElement[] = []) => {
  const doc = new PageDoc();
  doc.change([...writePages({ words: 3 })[0]!, ...more]);
  return { doc, page: { ...page, reading: { text: 'heaps are trees', ink: inkStamp(doc), at: 1 } } };
};
const none = [false, false];

it('adds the words that were read to an exported page', async () => {
  const { doc, page } = written();
  const words = exportWords(page, doc, none);
  expect(words.map((w) => w.text)).toEqual(['heaps', 'are', 'trees']);
  const pdf = await toPdf([{ page: { ...page, template: 'blank', colour: 'white' }, elements: doc.all(), words }], { title: 'Heaps' });
  expect(pdf.size).toBeGreaterThan(500);
});
it('leaves out words when the ink has changed since, or some of it is hidden', () => {
  const { doc, page } = written();
  expect(exportWords(page, doc, [true, false])).toEqual([]);
  expect(exportWords({ ...page, reading: null }, doc, none)).toEqual([]);
  doc.change(writePages({ words: 2, seed: 9 })[0]!);
  expect(exportWords(page, doc, none)).toEqual([]);
});
it('does not give away what is under tape', () => {
  const { doc, page } = written([{ kind: 'tape', layer: 0, at: 1, colour: '#ffcc00', x1: 0, y1: 0, x2: 595, y2: 842, width: 2000 }]);
  expect(exportWords(page, doc, none)).toEqual([]);
});
