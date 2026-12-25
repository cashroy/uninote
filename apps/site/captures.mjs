import { lecturePdf } from '../../e2e/samples.ts';

/**
 * Every picture of the app on the site. `capture.mjs` takes them from the real app with demo data.
 *
 * `ready: false` means the screen is not built yet. The site then shows a labelled gap, and
 * `npm run build:launch` refuses to build. When your milestone has built the screen, write `open`,
 * set `ready: true` and run `npm run captures -w @uninote/site`. Never add a picture by hand.
 */
/** Invented, like the demo library. The same file the tests use. */
const slides = lecturePdf();

/** A quiet sound, so that the player has something to open. */
function sound(seconds) {
  const wav = Buffer.alloc(44 + seconds * 8000, 128);
  wav.write('RIFF', 0); wav.writeUInt32LE(wav.length - 8, 4); wav.write('WAVEfmt ', 8); wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(8000, 24); wav.writeUInt32LE(8000, 28); wav.writeUInt16LE(1, 32); wav.writeUInt16LE(8, 34); wav.write('data', 36); wav.writeUInt32LE(wav.length - 44, 40);
  return wav;
}

const openPaper = async (page, name) => {
  await page.getByRole('link', { name: new RegExp(name) }).first().click();
  await page.getByRole('heading', { level: 1, name }).waitFor();
};

export const CAPTURES = {
  spaces: {
    ready: true, milestone: 1, device: 'computer', theme: 'light',
    alt: 'A paper called COMPX101 open in UniNote. Four papers sit along the top. Week 6 is open and lists slides, a note and a lab.',
    open: (page) => openPaper(page, 'COMPX101'),
  },
  'spaces-phone': {
    ready: true, milestone: 1, device: 'phone', theme: 'light',
    alt: 'The same paper on a phone, with Today, Papers, Add, Plan and Study along the bottom.',
    open: async (page) => {
      await page.getByRole('link', { name: 'COMPX101' }).first().click();
      await page.getByRole('heading', { level: 1, name: 'COMPX101' }).waitFor();
    },
  },
  files: {
    ready: true, milestone: 3, device: 'computer', theme: 'light',
    alt: 'Slides just added to COMPX101. UniNote has filed them as slides for week 5, and both can be changed in the small window at the side.',
    open: async (page) => {
      await openPaper(page, 'COMPX101');
      const picking = page.waitForEvent('filechooser');
      await page.getByRole('button', { name: 'Add files' }).click();
      await (await picking).setFiles([slides]);
      await page.getByRole('region', { name: 'Files being added' }).getByText('Added 1 file').waitFor();
    },
  },
  today: {
    ready: true, milestone: 6, device: 'computer', theme: 'dark',
    alt: 'Today in UniNote. Lab 5 is suggested first, due tomorrow, with a button to focus on it. The next classes and deadlines are below.',
    open: async (page) => {
      await page.getByRole('link', { name: 'Today' }).filter({ visible: true }).click();
      await page.getByRole('heading', { name: 'Start with' }).waitFor();
    },
  },
  plan: {
    ready: true, milestone: 6, device: 'phone', theme: 'dark',
    alt: 'Plan on a phone. A line to type a deadline in is at the top, and a lab, a test and a to-do are listed by when they are due.',
    open: async (page) => {
      await page.getByRole('link', { name: 'Plan', exact: true }).filter({ visible: true }).click();
      await page.getByRole('heading', { name: /^Tomorrow/ }).waitFor();
    },
  },
  ask: {
    ready: true, milestone: 5, device: 'computer', theme: 'light',
    alt: 'A question about breadth-first search, answered in two short parts. Each has a number that leads to the slide it came from, listed below with the words it used.',
    open: async (page) => {
      await page.evaluate(async () => {
        const { db } = window.uninoteDev;
        const paper = (await db.papers.list()).find((p) => p.name === 'COMPX101');
        const item = await db.items.create({ paperId: paper.id, type: 'file', kind: 'slides', title: 'Lecture 9: Graph algorithms', week: 5, position: 9 });
        const from = (passage, page, quote) => ({ passage, itemId: item.id, page, quote });
        const source = (page) => ({ itemId: item.id, title: item.title, page, unit: 'slide' });
        await db.local.set('ask', 'list', [{
          id: 'demo', question: 'When would I use breadth-first search instead of depth-first?', paperId: paper.id, itemId: null, at: Date.now(), state: 'done',
          sources: [source(3), source(4)],
          answer: {
            parts: [
              { text: 'Use **breadth-first search** when what you want is close to the start. It visits every neighbour before going any deeper, and keeps the vertices that are waiting in a queue.', citations: [from(0, 3, 'Visit every neighbour before going any deeper.')] },
              { text: 'Use **depth-first search** to follow one path to its end before trying another. It needs a stack, or recursion, to remember the way back.', citations: [from(1, 4, 'Follow one path to its end, then backtrack.')] },
            ],
            unsupported: [],
          },
        }]);
      });
      await page.goto(new URL('/app/ask/demo', page.url()).href);
      await page.getByRole('heading', { name: 'Sources' }).waitFor();
    },
  },
  study: {
    ready: true, milestone: 7, device: 'computer', theme: 'light',
    alt: 'A flashcard that asks what every recursive function needs, with its answer showing and four buttons to say how well it was known.',
    open: async (page) => {
      await page.evaluate(async () => {
        const { db } = window.uninoteDev;
        const paper = (await db.papers.list()).find((p) => p.name === 'COMPX101');
        const item = (await db.items.list()).find((i) => i.title === 'Lecture 11: Recursion');
        const deck = await db.decks.create({ paperId: paper.id, title: 'Recursion', sources: [{ itemId: item.id, page: null }] });
        await db.items.create({ paperId: paper.id, type: 'deck', kind: 'other', title: 'Recursion', week: 6, position: 9, deckId: deck.id });
        const cards = [
          ['What does every recursive function need?', 'A **base case** that stops it, and a **recursive case** that moves toward the base case.'],
          ['What happens without a base case?', 'It calls itself until the stack is full.'], ['What is kept on the call stack?', 'Where to go back to, and the values each call was using.'],
        ];
        for (const [position, [front, back]] of cards.entries()) await db.cards.create({ deckId: deck.id, front, back, position, source: { itemId: item.id, page: position + 3 } });
      });
      await page.goto(new URL('/app/study/cards?all=1', page.url()).href);
      await page.getByRole('button', { name: /Show answer/ }).click();
      await page.getByRole('button', { name: /Good/ }).waitFor();
    },
  },
  recorder: {
    ready: true, milestone: 8, device: 'computer', theme: 'dark',
    alt: 'A lecture recording with its transcript in lines that can be searched and played from, and a moment marked as being on the test.',
    open: async (page) => {
      const audio = sound(2940).toString('base64');
      await page.evaluate(async (audio) => {
        const { db, files } = window.uninoteDev;
        const paper = (await db.papers.list()).find((p) => p.name === 'COMPX101');
        const blob = await (await fetch(`data:audio/wav;base64,${audio}`)).blob();
        const { file } = await files.add(blob, 'Lecture 11.wav');
        const lines = [
          'Right, let us make a start. Today is recursion, which is a function that calls itself.', 'It sounds circular, so the first thing to ask is how it ever stops.',
          'Every recursive function needs a base case. That is the smallest input, where you already know the answer.', 'Then there is the recursive case, which has to move toward the base case each time.',
          'Look at the factorial on the slide. When n is one we return one, and that is our base case.', 'Otherwise we return n times the factorial of n minus one.',
          'If you forget the base case the calls never stop, and you run out of stack.', 'This comes up in the test every year, so make sure you can spot it.',
          'Now draw the calls as a tree. It is the easiest way to see how much work is being done.',
        ];
        const recording = await db.recordings.create({
          paperId: paper.id, fileId: file.id, title: 'Lecture 11: Recursion, recorded', durationSeconds: 2940, recordedAt: Date.now() - 86400000,
          marks: [{ at: 63, label: 'On the test' }], parts: [], transcriptState: 'done', transcriptId: 'demo', language: 'en',
          transcript: lines.map((text, i) => ({ start: i * 9, end: i * 9 + 8.5, text })),
        });
        const item = await db.items.create({ paperId: paper.id, type: 'recording', kind: 'recording', title: recording.title, week: 6, position: 9, recordingId: recording.id, fileId: file.id });
        history.replaceState(null, '', `/app/items/${item.id}`);
      }, audio);
      await page.reload();
      await page.getByRole('list', { name: 'Transcript' }).waitFor();
    },
  },
};

export const DEVICES = {
  computer: { width: 1280, height: 800, scale: 2, widths: [640, 1120, 1680, 2240] },
  phone: { width: 390, height: 844, scale: 3, widths: [320, 640, 960] },
};
