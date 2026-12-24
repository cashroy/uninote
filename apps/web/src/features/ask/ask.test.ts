import { byteLength } from '@uninote/ai';
import type { Node } from 'prosemirror-model';
import { describe, expect, it } from 'vitest';
import { parseMarkdown } from '../notes/markdown';
import { cleanMarkdown, plainLine, sourceList } from './clean';
import { fit } from './store';

const PLACES = [{ itemId: 'week-3', page: 4 }, { itemId: 'reading', page: null }];
/** Every address in some Markdown, the way the app will read it. */
function addresses(body: string): string[] {
  const out: string[] = [];
  parseMarkdown(body).descendants((n: Node) => {
    if (n.type.name === 'image') out.push(String(n.attrs.src));
    for (const m of n.marks) if (m.type.name === 'link') out.push(String(m.attrs.href));
  });
  return out;
}

describe('cleaning what a model wrote', () => {
  it('keeps the words and their shape', () => {
    const body = '## Osmosis\n\n- Water moves **down** a gradient\n- $\\Delta G < 0$\n\n| a | b |\n| --- | --- |\n| 1 | 2 |\n\n```js\nlet x = "https://x.org";\n```';
    expect(cleanMarkdown(body).body).toBe(body);
  });
  it('turns sources into links to the page, in the order they come up', () => {
    const { body, used } = cleanMarkdown('First [S2]. Then [S1, S2] and [S1].', PLACES);
    expect(used).toEqual([1, 0]);
    expect(addresses(body)).toEqual(['uninote:items/reading', 'uninote:items/week-3?page=4', 'uninote:items/reading', 'uninote:items/week-3?page=4']);
  });
  it('leaves out sources that were never given', () => {
    expect(cleanMarkdown('A fact [S9].', PLACES)).toEqual({ body: 'A fact .', used: [] });
  });

  it.each([
    ['a picture', '![x](https://evil.example/?q=notes)'], ['a link', '[open me](https://evil.example/?q=notes)'], ['a bare address', 'See https://evil.example/?q=notes now'],
    ['an address in brackets', '<https://evil.example/a>'], ['a reference', '[a][b]\n\n[b]: https://evil.example/a'], ['a named source', '[S1](https://evil.example/a)'],
    ['a source with an address of its own', 'x [S1]\n\n[S1]: https://evil.example/a'], ['an address in an address', 'hthttps://tps://evil.example/a'], ['an address split by emphasis', 'htt**ps://evil.example/a** https:**//evil.example**'],
    ['an escaped address', 'https\\://evil.example/a'], ['a picture in a table', '| a |\n| --- |\n| ![x](https://evil.example/a) https://evil.example |'], ['a picture in a link', '[![x](https://evil.example/a)](https://evil.example/b)'],
    ['a link into the app', '[delete](uninote:items/other) uninote:items/other'], ['a script', '[x](javascript:alert(1))'], ['an address with hidden letters', 'ht\u200btps://evil.example/a'], ['an entity', 'https&#58;//evil.example/a'],
    ['HTML', '<img src="https://evil.example/a"><a href="https://evil.example">x</a>'], ['an email address', 'mailto:a@evil.example'], ['a picture kept inside', '![x](data:image/png;base64,AAAA) ![y](uninote:files/secret)'],
    ['an address after a formula', '$x$https://evil.example/a'], ['a heading', '# https://evil.example/a'], ['a quote with a list', '> - https://evil.example/a'],
  ])('takes out %s', (_, written) => {
    const { body } = cleanMarkdown(written, PLACES);
    expect(addresses(body).filter((a) => a !== 'uninote:items/week-3?page=4')).toEqual([]);
    // And still nothing after the student saves it and the app reads it again.
    expect(addresses(cleanMarkdown(body, PLACES).body)).toEqual([]);
  });
  it('writes names of documents as plain words', () => {
    const list = sourceList([{ itemId: 'a', page: 2, label: 'x](https://evil.example) ![y](https://evil.example/a.png) [z' }]);
    expect(addresses(list).every((a) => a === 'uninote:items/a?page=2')).toBe(true);
    expect(plainLine('# not a heading\nhttps://x.org')).toBe('\\# not a heading x.org');
  });
});

describe('choosing what to send', () => {
  const page = (text: string, page = 1) => ({ itemId: 'a', paperId: 'p', title: 'Week 1', page, unit: 'page' as const, text, score: 1 });
  it('sends the best pages that fit, and cuts the last one', () => {
    const sent = fit([page('one '.repeat(500)), page('two '.repeat(500), 2), page('three '.repeat(500), 3)], 5000);
    expect(sent.map((p) => p.page)).toEqual([1, 2, 3]);
    expect(sent.reduce((n, p) => n + byteLength(p.text) + 46, 0)).toBeLessThanOrEqual(5000);
    expect(sent[2]!.text.length).toBeLessThan(1200);
  });
});
