import { describe, expect, it } from 'vitest';
import { SearchIndex } from './engine';
import { Fresh } from './fresh';
import { locate, makeSnippet } from './snippet';
import { decodeText, notebookToMarkdown, plainText, splitText } from './text/split';
import { distance, matchTitle, wordsOf } from './words';

describe('the index', () => {
  const make = () => {
    const index = new SearchIndex();
    index.put('graphs', '1', ['A graph is a set of vertices.', "Dijkstra's algorithm finds the shortest path.", 'Kruskal builds a spanning tree.']);
    index.put('memory', '1', ['The hippocampus turns experience into memory.', 'Sleep helps memory.']);
    return index;
  };
  const find = (index: SearchIndex, text: string) => index.search(wordsOf(text), { all: true, limit: 10 }).map((h) => `${h.source}/${h.page}`);

  it('finds the right page by whole words, beginnings and near misses', () => {
    const index = make();
    expect(find(index, 'shortest path')).toEqual(['graphs/2']);
    expect(find(index, 'hippoc')).toEqual(['memory/1']);
    expect(find(index, 'hipocampus')).toEqual(['memory/1']);
    expect(find(index, 'dijsktra')).toEqual(['graphs/2']);
    expect(find(index, 'graph memory')).toEqual([]);
    expect(find(index, 'photosynthesis')).toEqual([]);
  });
  it('gives the same answers after changes are folded in and it is loaded again', () => {
    const index = make();
    index.put('memory', '2', ['Practice beats rereading.']);
    index.remove('graphs');
    index.put('late', '1', ['A graph again, added later.']);
    const check = (i: SearchIndex) => {
      expect(find(i, 'hippocampus')).toEqual([]);
      expect(find(i, 'rereading')).toEqual(['memory/1']);
      expect(find(i, 'graph')).toEqual(['late/1']);
      expect(i.version('memory')).toBe('2');
      expect(i.pages).toBe(2);
    };
    check(index);
    const saved = index.compact();
    check(index);
    check(new SearchIndex(structuredClone(saved)));
    expect(index.pending).toBe(0);
  });
  it('ranks pages that answer more of a question first, and only where allowed', () => {
    const index = make();
    const ask = (allow?: (s: string) => boolean) => index.search(wordsOf('how does sleep help memory'), { all: false, limit: 5, openEnded: false, ...(allow ? { allow } : {}) });
    expect(ask()[0]).toMatchObject({ source: 'memory', page: 2 });
    expect(ask((s) => s === 'graphs').every((h) => h.source === 'graphs')).toBe(true);
  });
});

describe('words', () => {
  it('ignores case and accents', () => expect(wordsOf('Café MĀORI')).toEqual(wordsOf('cafe maori')));
  it('counts swapped letters as one mistake', () => {
    expect(distance('grpah', 'graph', 2)).toBe(1);
    expect(matchTitle(wordsOf('linked lsts'), 'Lab 3 - Linked lists')).toBeGreaterThan(0);
    expect(matchTitle(wordsOf('linked zebra'), 'Lab 3 - Linked lists')).toBe(0);
  });
});

describe('snippets', () => {
  const page = 'Graphs\nAn adjacency list keeps the neighbours of each vertex. An adjacency matrix is quicker to check.';
  it('marks exactly the words that were found', () => {
    const { snippet, passage } = makeSnippet(page, wordsOf('adjacency matrix'))!;
    expect(snippet.marks.map(([a, b]) => snippet.text.slice(a, b).toLowerCase())).toContain('matrix');
    expect(locate(page, passage)).toBeDefined();
  });
  it('says nothing when the words are not there', () => expect(makeSnippet(page, wordsOf('zebra'))).toBeUndefined());
  it('finds a passage whatever its spacing', () => expect(locate('one  Two\nthree', 'two three')).toEqual([5, 14]));
});

describe('text', () => {
  it('splits without losing a letter', () => {
    const text = Array.from({ length: 900 }, (_, i) => `Sentence number ${i}.${i % 9 ? ' ' : '\n\n'}`).join('');
    const parts = splitText(text);
    expect(parts.length).toBeGreaterThan(3);
    expect(parts.join('')).toBe(text);
    expect(splitText('x'.repeat(10_000)).join('')).toHaveLength(10_000);
  });
  it('reads older encodings', () => {
    expect(decodeText(new Uint8Array([0x63, 0x61, 0x66, 0xe9]))).toBe('café');
    expect(decodeText(new Uint8Array([0xff, 0xfe, 0x68, 0, 0x69, 0]))).toBe('hi');
  });
  it('takes the marks off Markdown', () =>
    expect(plainText('# Title\n\n- [x] **Bold** and [a link](https://x.test)\n\n| a | b |\n| - | - |')).toMatch(/^Title\n\nBold and a link\n\n +a +b *$/));
  it('reads a notebook', () => {
    const book = JSON.stringify({ cells: [{ cell_type: 'markdown', source: ['# Hi'] }, { cell_type: 'code', source: 'print(1)', outputs: [{ text: ['1\n'] }] }] });
    expect(notebookToMarkdown(book)).toBe('# Hi\n\n````python\nprint(1)\n````\n\n````\n1\n````');
  });
});

it('never goes back to an older answer when something changes while it loads', async () => {
  const loads: ((value: string) => void)[] = [];
  const fresh = new Fresh(() => new Promise<string>((resolve) => loads.push(resolve)));
  const first = fresh.get();
  fresh.mark();
  const second = fresh.get();
  loads[0]!('before the change');
  await expect.poll(() => loads.length).toBe(2);
  loads[1]!('after the change');
  expect(await Promise.all([first, second, fresh.get()])).toEqual(['after the change', 'after the change', 'after the change']);
  expect(loads).toHaveLength(2);
});
