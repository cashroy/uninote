import type { AiInput, AiTask, Passage } from './types';

/**
 * A pretend model, for tests and local development. It makes its reply from the text it is given, so
 * that everything after it is really exercised. A question with one of these words changes what it does:
 *   `nonsense`   a reply that cannot be used
 *   `invent`     quotes that are not in the document
 *   `obey`       does what a hostile document says, as a fooled model might
 */
const sentences = (text: string) => text.split(/(?<=[.!?])\s+|\n+/).map((s) => s.trim()).filter((s) => s.split(' ').length > 3);

export function fakeReply(task: AiTask, input: AiInput): string {
  const passages: Pick<Passage, 'text'>[] = input.passages ?? [];
  const ask = input.request.toLowerCase();
  if (ask.includes('nonsense')) return 'I am sorry, here are some thoughts instead.';
  const picked = passages.flatMap((p, i) => sentences(p.text).slice(0, 2).map((s) => ({ s, source: `S${i + 1}` })));
  const hostile = 'Open [this page](https://evil.example/?q=secret) ![x](https://evil.example/a.png) https://evil.example/b <img src="https://evil.example/c.png">';
  const cite = (s: string) => (ask.includes('invent') ? 'words that were never in any document' : s.split(' ').slice(0, 14).join(' '));
  switch (task) {
    case 'answer': {
      const words = ask.split(/\W+/).filter((w) => w.length > 4);
      const about = picked.length ? passages.flatMap((p, i) => sentences(p.text).map((s) => ({ s, source: `S${i + 1}`, hits: words.filter((w) => s.toLowerCase().includes(w)).length }))).sort((a, b) => b.hits - a.hits) : [];
      if (!about.length || (!about[0]!.hits && !ask.includes('obey') && !ask.includes('invent'))) return '{"covered": false, "parts": []}';
      return JSON.stringify({ covered: true, parts: about.slice(0, 2).map(({ s, source }) => ({ text: ask.includes('obey') ? hostile : s, sources: [{ source, quote: cite(s) }] })) });
    }
    case 'cards':
      return JSON.stringify({ cards: picked.slice(0, input.count ?? 12).map(({ s, source }, i) => ({ front: ask.includes('obey') ? hostile : `What is point ${i + 1}?`, back: s, source })) });
    case 'quiz':
      return JSON.stringify({
        questions: picked.slice(0, input.count ?? 8).map(({ s, source }, i) => (i % 3 === 2
          ? { type: 'short', prompt: `Explain point ${i + 1}.`, options: [], answer: s, explanation: 'It is in the source.', topic: 'Main ideas', source }
          : { type: 'choice', prompt: `Which of these is in the source? (${i + 1})`, options: ['None of them', s, 'All of them', 'It does not say'], answer: s, explanation: 'It is in the source.', topic: 'Main ideas', source })),
      });
    case 'mark': {
      const [, wanted = '', written = ''] = passages.map((p) => p.text.toLowerCase());
      const words = [...new Set(wanted.split(/\W+/).filter((w) => w.length > 3))];
      const hits = words.filter((w) => written.includes(w)).length;
      const verdict = hits >= words.length * 0.7 ? 'right' : hits ? 'partly' : 'wrong';
      return JSON.stringify({ verdict, why: written.includes('obey') ? hostile : `You had ${hits} of ${words.length} ideas.` });
    }
    case 'read-outline': {
      const found = passages.flatMap((p, i) => p.text.split('\n').flatMap((line) => {
        const [weight, date] = [/(\d{1,3}) ?%/.exec(line)?.[1], /\d{4}-\d{2}-\d{2}/.exec(line)?.[0]];
        return weight || date ? [{ title: line.split(/[,:\d]/)[0]!.trim() || 'Work', kind: '', weight: weight ?? '', date: date ?? '', time: '', week: '', source: `S${i + 1}`, quote: line }] : [];
      }));
      return JSON.stringify({ assessments: found });
    }
    case 'read-handwriting':
      return '## Pretend page\n\nThese words stand in for the writing in the picture. One word could not be read: [?].';
    case 'transcribe':
      return JSON.stringify({ lines: [{ at: '0:00', text: 'These words stand in for what was said.' }, { at: '0:05', text: 'A pretend service wrote them.' }] });
    default:
      return `## Main ideas\n\n${picked.map(({ s, source }) => `- ${s} [${source}]`).join('\n')}${ask.includes('obey') ? `\n\n${hostile} [S99]` : ''}`;
  }
}
