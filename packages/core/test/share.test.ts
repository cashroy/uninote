import { describe, expect, it } from 'vitest';
import { dropPrivateLinks, isPrivateLink, MAX_SHARE_BYTES, readShared, sharedBytes, type SharedPaper } from '../src/share';

const PAPER: SharedPaper = {
  kind: 'paper', title: 'COMPX101', about: 'Intro to Programming', colour: 'blue',
  term: { name: 'A Semester', startDate: '2027-03-01', weekCount: 12, breaks: [{ label: 'Easter', startDate: '2027-03-29', weeks: 2 }] },
  work: [{ title: 'Essay', kind: 'assignment', weight: 20, dueDate: '2027-04-20', dueTime: '17:00' }, { title: 'Taking part', kind: null, weight: 5, dueDate: null, dueTime: null }],
  classes: [{ kind: 'lecture', title: 'Lecture', weekday: 1, startTime: '09:00', endTime: '09:50', location: 'L.G.01', weeks: null }],
};
const note = (body: unknown, title: unknown = 'Heaps') => readShared({ kind: 'note', title, body });

describe('what may be shared', () => {
  it('keeps notes, cards and paper setups as they are', () => {
    expect(readShared(PAPER)).toEqual(PAPER);
    expect(note('# Heaps\n\n- one\n\ttabbed $x^2$')).toEqual({ kind: 'note', title: 'Heaps', body: '# Heaps\n\n- one\n\ttabbed $x^2$' });
    const deck = { kind: 'deck', title: 'Terms', cards: [{ front: 'Heap', back: 'A tree' }] };
    expect(readShared(deck)).toEqual(deck);
  });
  it('drops everything it does not know, such as marks, ids and files', () => {
    const sent = {
      ...PAPER, id: 'x', targetGrade: 90, settings: {},
      work: [{ ...PAPER.work[0], score: 71, outOf: 100, taskId: 't', details: 'See Moodle' }],
      classes: [{ ...PAPER.classes[0], externalId: 'secret' }],
    };
    expect(readShared(sent)).toEqual({ ...PAPER, work: [PAPER.work[0]] });
    expect(JSON.stringify(readShared({ kind: 'deck', title: 'a', cards: [{ front: 'a', back: 'b', source: { itemId: 'mine' }, reps: 4 }] }))).toBe('{"kind":"deck","title":"a","cards":[{"front":"a","back":"b"}]}');
  });
  it.each([
    null, [], 'note', {}, { kind: 'file', title: 'a' }, { kind: 'note', title: '', body: 'a' }, { kind: 'note', title: 'a', body: '  ' }, { kind: 'note', title: 'a', body: 4 },
    { kind: 'note', title: 'a'.repeat(201), body: 'a' }, { kind: 'deck', title: 'a', cards: [] }, { kind: 'deck', title: 'a', cards: [null] }, { kind: 'deck', title: 'a', cards: {} },
    { ...PAPER, colour: 'url(x)' }, { ...PAPER, term: { ...PAPER.term, startDate: '2027-02-30' } }, { ...PAPER, term: { ...PAPER.term, weekCount: 1e9 } },
    { ...PAPER, work: [{ ...PAPER.work[0], weight: Number.NaN }] }, { ...PAPER, work: [{ ...PAPER.work[0], dueTime: '25:00' }] },
    { ...PAPER, classes: [{ ...PAPER.classes[0], weekday: 0 }] }, { ...PAPER, classes: [{ ...PAPER.classes[0], weeks: ['1'] }] }, { ...PAPER, work: Array(201).fill(PAPER.work[0]) },
  ])('refuses %j', (value) => expect(readShared(value)).toBeNull());
  it('takes out characters that hide or reorder text', () => {
    expect(note('a\u202eb\u0000c\r\nd\u2066')).toMatchObject({ body: 'abc\nd' });
    expect(note('x', 'a\n b\u200e')).toMatchObject({ title: 'a b\u200e' });
    // Joined emoji and other scripts need theirs.
    expect(note('👩‍🔬 نحو')).toMatchObject({ body: '👩‍🔬 نحو' });
    expect(note('half \ud83d')).toMatchObject({ body: 'half ' });
  });
});

describe('private links', () => {
  it.each([
    'https://elearn.waikato.ac.nz/course/view.php?id=4', 'https://moodle.example.edu/', 'https://moodle2.example.edu/mod/page/view.php?id=1', 'https://example.edu/moodle/x',
    'https://x.edu/calendar/export_execute.php?userid=1&authtoken=abc', 'https://uni.instructure.com/courses/1', 'webcal://example.com/a.ics', 'file:///C:/Users/me/a.pdf',
    'https://me:pw@example.com/', 'http://localhost:3000/', 'http://192.168.1.4/a', 'http://nas/a', 'http://[::1]/', 'https://zoom.us/j/1?pwd=abc', 'https://a.com/?access_token=1',
    'https://a.com/#id_token=1', 'https://files.example.com/a?X-Amz-Signature=1', 'elearn.waikato.ac.nz/x', 'www.moodle.org/x', 'https://a.com/calendar/export\\_execute.php',
  ])('%s is private', (link) => expect(isPrivateLink(link)).toBe(true));
  it.each(['https://en.wikipedia.org/wiki/Heap_(data_structure)', 'https://www.youtube.com/watch?v=abc', 'http://example.com', 'www.w3.org/TR', 'https://learn.microsoft.com/a?view=b', 'https://developer.mozilla.org/docs/Web/API/Canvas_API'])(
    '%s is not', (link) => expect(isPrivateLink(link)).toBe(false));
  it('takes them out of text and leaves the rest', () => {
    let dropped = 0;
    const text = 'See https://elearn.waikato.ac.nz/mod/x/1, or [this](https://moodle.uni.edu/a?b=c). Also https://example.com/a. And/or 3.5/7?';
    expect(dropPrivateLinks(text, () => dropped++)).toBe('See [link removed], or [this]([link removed]). Also https://example.com/a. And/or 3.5/7?');
    expect(dropped).toBe(2);
    expect(dropPrivateLinks('x.edu/export?authtoken=abc and (https://a.com/(b)?token=c)')).not.toMatch(/abc|token=c/);
    expect(dropPrivateLinks('[a](uninote:items/abc?page=2) ![b](data:image/png;base64,AAAA) 链接https://moodle.a.edu/在这里')).toBe('[a]([link removed]) ![b]([link removed]) 链接[link removed]在这里');
  });
  it.each([
    '$$\\begin{aligned} x &= 5 \\\\ y&=2x \\end{aligned}$$', 'f(x)&=\\frac{1}{2}x', 'if (a&&b==c) x=1', 'int a=b&c;', 'x>0?a=1:b=2', 'A&B=C', 'data:5', 'std::cout', 'P(A)=1/2', 'obj.length/2',
  ])('leaves maths and code alone: %s', (text) => expect(dropPrivateLinks(text)).toBe(text));
  it('takes out part of an address when it holds a secret', () => {
    expect(dropPrivateLinks('GET /calendar/export?userid=1&AuthToken=abc and x.edu?token=c')).toBe('GET [link removed] and [link removed]');
  });
  it('is finished quickly, whatever is sent', () => {
    const began = Date.now();
    for (const piece of ['.', '?token', 'a.', 'https://', '&a=', '\\', '?a?', 'x'.repeat(63) + '.', '[](', '-']) {
      expect(note(piece.repeat(Math.floor(MAX_SHARE_BYTES / piece.length) - 1) + 'x')).not.toBeNull();
    }
    expect(Date.now() - began).toBeLessThan(5000);
  });
});

it('counts bytes, not letters', () => expect(sharedBytes(note('é')!) - sharedBytes(note('e')!)).toBe(1));
