/**
 * Every picture of the app on the site. `capture.mjs` takes them from the real app with demo data.
 *
 * `ready: false` means the screen is not built yet. The site then shows a labelled gap, and
 * `npm run build:launch` refuses to build. When your milestone has built the screen, write `open`,
 * set `ready: true` and run `npm run captures -w @uninote/site`. Never add a picture by hand.
 */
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
    ready: false, milestone: 3, device: 'computer', theme: 'light',
    wants: 'A file just dropped into a paper, with its guessed type and week showing.',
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
    ready: false, milestone: 5, device: 'computer', theme: 'light',
    wants: 'An answer with its sources, one of them open beside it.',
  },
  study: {
    ready: false, milestone: 7, device: 'computer', theme: 'light',
    wants: 'A quiz question or a card, made from a document in the demo library.',
  },
  recorder: {
    ready: false, milestone: 8, device: 'computer', theme: 'dark',
    wants: 'A finished recording with its transcript beside the slides.',
  },
};

export const DEVICES = {
  computer: { width: 1280, height: 800, scale: 2, widths: [640, 1120, 1680, 2240] },
  phone: { width: 390, height: 844, scale: 3, widths: [320, 640, 960] },
};
