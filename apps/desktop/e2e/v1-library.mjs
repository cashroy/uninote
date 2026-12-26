import { createHash } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';

/** A made-up version 1 library, in the way version 1.18 keeps it. */
export function library(root, many) {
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
    ...Array.from({ length: many }, (_, i) => doc(`m${i}`, 'Readings', `Reading ${i}.txt`, `Reading number ${i}. `.repeat(20_000))),
    { ...doc('gone', 'Readings', 'x.txt', 'x'), fileName: 'Lost.pdf', absPath: path.join(base, 'Readings/Lost.pdf') },
  ];
  put('settings.json', JSON.stringify({ onboarded: true, theme: 'dark', githubToken: 'ghp_made_up_secret', geminiKey: 'made-up-gemini-secret' }));
  put('library.json', JSON.stringify({
    tests: [], years: [{ id: 'y1', name: '2026', semesters: [{ id: 's1', name: 'Semester A', papers: [{ id: 'p1', code: 'COMPX101', name: 'Programming' }] }] }], docs,
    todos: [{ id: 'k1', text: 'Buy a pen', done: false }], timetable: { entries: [], termStart: '2026-03-02', termEnd: '2026-06-12', breaks: [] },
  }));
}
/** Every file with its bytes and times, to prove that nothing was touched. */
export const print = (root) => readdirSync(root, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => path.join(e.parentPath, e.name)).sort()
  .map((f) => `${f} ${statSync(f).mtimeMs} ${createHash('sha256').update(readFileSync(f)).digest('hex')}`).join('\n');
