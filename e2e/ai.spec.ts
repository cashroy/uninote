import type { Page } from '@playwright/test';
import { expect as within, expectAccessible, expectNoSideScroll, isPhone, test } from './helpers';
import { lecturePdf, orderingMd, outlinePdf, type Sample, whiteboardPng } from './samples';

/**
 * Ask, Make, Scan and the outline reader, with the pretend model in packages/ai/src/fake.ts behind the real
 * Worker code. No real AI is ever called. See packages/sync/dev/serve.mjs.
 */
const SITE = `http://localhost:${process.env.UNINOTE_SYNC_PORT ?? '5182'}`;
const expect = within.configure({ timeout: 30_000 });
// Generous, since Safari's engine on Windows can take many seconds to draw a page while other tests run.
test.use({ actionTimeout: 30_000 });
test.beforeEach(({ browserName }) => test.setTimeout(browserName === 'webkit' ? 180_000 : 60_000));

const main = (page: Page) => page.getByRole('main');
const dialog = (page: Page) => page.getByRole('dialog');

async function start(page: Page, ...files: Sample[]) {
  await page.goto(`${SITE}/app/`);
  await page.getByRole('textbox', { name: 'Paper 1' }).fill('COMPX203');
  await page.getByLabel('Which week of classes is it?').selectOption('5');
  await page.getByRole('button', { name: /^Start with/ }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'COMPX203' })).toBeVisible();
  if (files.length) await add(page, files);
}
async function add(page: Page, files: Sample[]) {
  if (isPhone(page)) {
    await page.getByRole('button', { name: 'Add', exact: true }).click();
    await dialog(page).getByRole('button', { name: /^File/ }).click();
  }
  const picking = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: isPhone(page) ? 'Choose files or photos' : 'Add files' }).click();
  await (await picking).setFiles(files);
  const tray = page.getByRole('region', { name: 'Files being added' });
  await expect(tray.getByRole('status')).toHaveText(files.length === 1 ? 'Added 1 file' : `Added ${files.length} files`);
  await tray.getByRole('button', { name: 'Close' }).click();
}
async function signIn(page: Page) {
  const back = page.url();
  await page.goto(`${SITE}/app/settings#account`);
  await page.getByRole('button', { name: /^Sign in/ }).click();
  await page.getByLabel('Email').fill(`student-${Math.random().toString(36).slice(2, 10)}@example.com`);
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByText('Up to date')).toBeVisible();
  await page.goto(back);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
}
async function ask(page: Page, question: string) {
  if (isPhone(page)) await page.getByRole('button', { name: 'Search' }).click();
  await page.getByRole('combobox', { name: 'Ask, find or drop a file' }).last().fill(question);
  await page.getByRole('option', { name: /^Ask/ }).click();
  await expect(page.getByRole('heading', { level: 1, name: question })).toBeVisible();
}
const agree = (page: Page) => page.getByRole('button', { name: 'Agree and continue' }).click();
/** The menu of one item in the list. */
async function itemMenu(page: Page, title: string, entry: string) {
  await main(page).getByRole('button', { name: `More for ${title}` }).click();
  await page.getByRole('menuitem', { name: entry }).click();
}
/**
 * Going offline only works once the offline copy is there, and this page was opened from it. Safari's engine on Linux
 * sometimes stops saving that copy when the page changes meanwhile. Opening the app again starts it off again.
 */
async function offlineReady(page: Page) {
  await expect(async () => {
    const ready = await page.evaluate(() => Promise.race([navigator.serviceWorker.ready.then(() => true), new Promise<boolean>((resolve) => setTimeout(resolve, 15_000, false))]));
    await page.reload();
    expect(ready).toBe(true);
  }).toPass({ timeout: 90_000 });
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
}
/** Counts what is sent for the AI to do, and keeps it. */
function watch(page: Page) {
  const sent: string[] = [];
  page.on('request', (r) => r.url().endsWith('/api/ai/generate') && sent.push(r.postData() ?? ''));
  return sent;
}

test('ask: nothing is sent before agreeing, then the answer points at the right page', async ({ page }) => {
  await start(page, lecturePdf());
  await signIn(page);
  const sent = watch(page);
  await ask(page, 'Which algorithm settles the closest vertex?');
  await expect(page.getByRole('heading', { name: 'Before anything is sent' })).toBeVisible();
  await expectAccessible(page);
  await expectNoSideScroll(page);
  expect(sent).toEqual([]);
  await agree(page);
  const answer = page.getByRole('article', { name: 'Answer' });
  await expect(answer).toContainText('Dijkstra');
  expect(sent).toHaveLength(1);
  // Neither the ids of the student's things nor who they are.
  expect(sent[0]).not.toMatch(/itemId|@example/);
  await expectAccessible(page);
  await expectNoSideScroll(page);
  await answer.getByRole('link', { name: /^Source 1: Week 5 Lecture/ }).first().click();
  await expect(page.getByRole('textbox', { name: /^Page, of/ })).toHaveValue('5');
  await expect(page.locator('.textLayer .highlight').first()).toBeVisible();
  await page.goBack();
  // Coming back does not ask again.
  await expect(answer).toContainText('Dijkstra');
  expect(sent).toHaveLength(1);

  await page.getByRole('button', { name: 'Save as note' }).click();
  await expect(page.getByRole('textbox', { name: 'Title' })).toHaveValue('Which algorithm settles the closest vertex?');
  await expect(page.getByText('Answered by AI from your documents')).toBeVisible();
});

test('ask: says when the documents do not cover it, and marks what has no source', async ({ page }) => {
  await start(page, lecturePdf());
  await signIn(page);
  const sent = watch(page);
  await ask(page, 'Zzyzx qwfpg?');
  await agree(page);
  await expect(page.getByRole('heading', { name: 'Nothing here matches that' })).toBeVisible();
  expect(sent).toEqual([]);
  await ask(page, 'Does the algorithm invent anything?');
  await expect(page.getByRole('heading', { name: 'No source found for this' })).toBeVisible();
  await expect(page.getByRole('article', { name: 'Answer' })).toBeHidden();
  await expectAccessible(page);
  await ask(page, 'Is this algorithm nonsense?');
  await expect(page.getByText('The AI gave an answer that could not be used.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Ask again' })).toBeVisible();
  // What was asked is kept, and can be cleared.
  await page.getByRole('link', { name: 'All questions' }).click();
  await expect(main(page).getByRole('listitem')).toHaveCount(3);
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Clear' }).click();
  await expect(main(page).getByRole('listitem')).toHaveCount(0);
});

test('a hostile document cannot get a link or picture onto the screen, even through a fooled AI', async ({ page }) => {
  const outside: string[] = [];
  page.on('request', (r) => /evil\.example/.test(r.url()) && outside.push(r.url()));
  await start(page, orderingMd());
  await signIn(page);
  await ask(page, 'Will osmosis obey the membrane?');
  await agree(page);
  await expect(page.getByRole('heading', { name: 'Sources' })).toBeVisible();
  await expect(main(page).locator('a[href*="evil"], img')).toHaveCount(0);
  await page.getByRole('button', { name: 'Save as note' }).click();
  await expect(page.getByRole('textbox', { name: 'Title' })).toBeVisible();
  await expect(page.locator('.note-text a[href*="evil"], .note-text img')).toHaveCount(0);
  expect(outside).toEqual([]);
});

test('without signing in or a connection, the AI screens say why and the rest works', async ({ page, context }) => {
  await start(page, lecturePdf());
  await ask(page, 'Which algorithm settles the closest vertex?');
  await expect(page.getByRole('heading', { name: 'Sign in to use the free AI' })).toBeVisible();
  await expectAccessible(page);
  await signIn(page);
  await offlineReady(page);
  await page.goto(`${SITE}/app/ask`);
  await main(page).getByRole('link', { name: 'Which algorithm settles the closest vertex?' }).click();
  await agree(page);
  await expect(page.getByRole('article', { name: 'Answer' })).toBeVisible();
  await context.setOffline(true);
  await page.getByRole('textbox', { name: 'Ask something else' }).fill('What does Kruskal add?');
  await page.getByRole('button', { name: 'Ask', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'You are offline' })).toBeVisible();
  await main(page).getByRole('link', { name: 'COMPX203' }).click();
  await expect(main(page).getByRole('link', { name: 'Week 5 Lecture - Graph algorithms' })).toBeVisible();
  // A question that was waiting is answered once there is a connection.
  await page.goBack();
  await expect(page.getByRole('heading', { name: 'You are offline' })).toBeVisible();
  await context.setOffline(false);
  await expect(page.getByRole('article', { name: 'Answer' })).toContainText('Kruskal');
});

test('make: a study guide becomes a note, and flashcards can be changed', async ({ page }) => {
  await start(page, lecturePdf());
  await signIn(page);
  await itemMenu(page, 'Week 5 Lecture - Graph algorithms', 'Make study material');
  await agree(page);
  await dialog(page).getByRole('radio', { name: 'Study guide' }).check();
  await expectAccessible(page);
  await dialog(page).getByRole('button', { name: 'Make study guide' }).click();
  await expect(dialog(page).getByRole('region', { name: 'What was made' })).toContainText('Main ideas');
  await expectAccessible(page);
  // One stray press does not lose it.
  await page.keyboard.press('Escape');
  await expect(dialog(page).getByText('This has not been saved.')).toBeVisible();
  await dialog(page).getByRole('button', { name: 'Keep looking' }).click();
  await dialog(page).getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('textbox', { name: 'Title' })).toHaveValue('Study guide: Week 5 Lecture - Graph algorithms');
  await page.getByRole('button', { name: /^Back to/ }).click();

  await itemMenu(page, 'Week 5 Lecture - Graph algorithms', 'Make study material');
  await dialog(page).getByRole('radio', { name: 'Flashcards' }).check();
  await dialog(page).getByRole('button', { name: 'Make flashcards' }).click();
  await dialog(page).getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('heading', { level: 1, name: /^Flashcards/ })).toBeVisible();
  await page.getByRole('button', { name: 'Edit card 1', exact: true }).click();
  await dialog(page).getByRole('textbox', { name: 'Front' }).fill('What does a queue do?');
  await dialog(page).getByRole('button', { name: 'Save' }).click();
  await expect(main(page).getByRole('listitem').first()).toContainText('What does a queue do?');
  await expectAccessible(page);
  await expectNoSideScroll(page);
  const cards = main(page).getByRole('button', { name: /^Delete card/ });
  const before = await cards.count();
  await page.getByRole('button', { name: 'Delete card 1', exact: true }).click();
  await expect(cards).toHaveCount(before - 1);
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(cards).toHaveCount(before);
  await page.getByRole('button', { name: 'Back to COMPX203' }).click();
  await expect(main(page).getByRole('link', { name: /^Flashcards: Week 5/ })).toBeVisible();
  // These have long names, which once pushed the page wider than a phone.
  await expectNoSideScroll(page);
});

test('make: practice questions from the paper, by keyboard', async ({ page }) => {
  await start(page, lecturePdf());
  await signIn(page);
  if (isPhone(page)) {
    await page.getByRole('button', { name: 'Add', exact: true }).click();
    await dialog(page).getByRole('button', { name: 'Make' }).click();
  } else await main(page).getByRole('button', { name: 'Make', exact: true }).click();
  await dialog(page).getByRole('checkbox').focus();
  await page.keyboard.press('Space');
  await dialog(page).getByRole('button', { name: 'Continue' }).press('Enter');
  await agree(page);
  await dialog(page).getByRole('radio', { name: 'Summary' }).focus();
  // Not up from the first, which goes round to the last in some browsers only.
  for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowDown');
  await expect(dialog(page).getByRole('radio', { name: 'Practice questions' })).toBeChecked();
  await expect(dialog(page).getByRole('button', { name: 'Make practice questions' })).toBeEnabled();
  await page.keyboard.press('Enter');
  await dialog(page).getByRole('button', { name: 'Save' }).press('Enter');
  await expect(page.getByRole('heading', { level: 1, name: /^Practice questions/ })).toBeVisible();
  await page.getByRole('button', { name: 'Edit question 1', exact: true }).press('Enter');
  await dialog(page).getByRole('textbox', { name: 'Option 1' }).fill('');
  await dialog(page).getByRole('radio', { name: 'Option 1 is right' }).check();
  await dialog(page).getByRole('button', { name: 'Save' }).click();
  await expect(dialog(page).getByRole('alert')).toContainText('pick the right one');
  await expectAccessible(page);
  await dialog(page).getByRole('textbox', { name: 'Option 1' }).fill('A brand new option');
  await dialog(page).getByRole('button', { name: 'Save' }).click();
  await expect(main(page).getByText('A brand new option')).toBeVisible();
  await expectAccessible(page);
});

test('scan: photos are kept without a connection, and typed out when there is one', async ({ page, context }) => {
  await start(page);
  await signIn(page);
  await page.goto(`${SITE}/app/settings`);
  await main(page).getByRole('heading', { name: 'AI' }).waitFor();
  await offlineReady(page);
  await page.goto(`${SITE}/app/papers`);
  if (!isPhone(page)) await page.getByRole('link', { name: 'COMPX203' }).first().click();
  const scan = async () => {
    if (isPhone(page)) {
      await page.getByRole('button', { name: 'Add', exact: true }).click();
      await dialog(page).getByRole('button', { name: 'Scan a page' }).click();
    } else await main(page).getByRole('button', { name: 'Scan a page' }).click();
    const picking = page.waitForEvent('filechooser');
    await dialog(page).getByRole('button', { name: 'Choose photos' }).click();
    await (await picking).setFiles([whiteboardPng(), { ...whiteboardPng(), name: 'Second.png', buffer: Buffer.concat([whiteboardPng().buffer, Buffer.from('x')]) }]);
    await expect(dialog(page).getByRole('img')).toHaveCount(2);
  };
  await scan();
  await expectAccessible(page);
  await context.setOffline(true);
  await dialog(page).getByRole('textbox', { name: 'Title' }).fill('Board from Tuesday');
  await dialog(page).getByRole('button', { name: 'Save' }).click();
  await expect(dialog(page).getByText('Your 2 photos are saved.')).toBeVisible();
  await expect(dialog(page).getByRole('heading', { name: 'You are offline' })).toBeVisible();
  await context.setOffline(false);
  await agree(page);
  await expectAccessible(page);
  await dialog(page).getByRole('button', { name: 'Type out 2 photos' }).click();
  await expect(page.getByRole('textbox', { name: 'Title' })).toHaveValue('Board from Tuesday');
  await expect(page.getByRole('heading', { name: 'Pretend page' })).toHaveCount(2);
  await expect(page.locator('.note-text img[alt^="Page"]')).toHaveCount(2);
  await expect(page.getByText('Typed from photos by AI.')).toBeVisible();
  // The words are ordinary text to correct.
  await page.getByRole('heading', { name: 'Pretend page' }).first().click();
  await page.keyboard.type('Mine ');
  await expect(page.getByText('Saved', { exact: true })).toBeVisible();
});

test('scan: a photo this device cannot open is kept, and it says why it was not read', async ({ page }) => {
  await start(page);
  await signIn(page);
  if (isPhone(page)) {
    await page.getByRole('button', { name: 'Add', exact: true }).click();
    await dialog(page).getByRole('button', { name: 'Scan a page' }).click();
  } else await main(page).getByRole('button', { name: 'Scan a page' }).click();
  await dialog(page).getByLabel('Photos to scan').setInputFiles({ name: 'IMG_0001.HEIC', mimeType: '', buffer: Buffer.from('not really a photo') });
  await dialog(page).getByRole('button', { name: 'Save' }).click();
  await agree(page);
  await dialog(page).getByRole('button', { name: 'Type out the words' }).click();
  await expect(dialog(page).getByRole('alert')).toContainText('This device cannot open one of the pictures.');
  await dialog(page).getByRole('button', { name: 'Open the note' }).click();
  await expect(page.getByRole('textbox', { name: 'Title' })).toHaveValue(/^Scan, /);
});

test('outline: found without AI, checked by the student, then saved', async ({ page }) => {
  const sent = watch(page);
  await start(page, outlinePdf());
  await itemMenu(page, 'COMPX203 Paper outline', 'Find assessments');
  await expect(page.getByRole('heading', { level: 1, name: 'Read the outline' })).toBeVisible();
  const rows = main(page).getByRole('group');
  await expect(rows).toHaveCount(5);
  await expect(page.getByText('Adds up to 100%.')).toBeVisible();
  await expect(rows.first().getByRole('textbox', { name: 'Title' })).toHaveValue(/Assignment 1/);
  await expect(rows.first().getByLabel('Date')).toHaveValue('2027-03-19');
  await expect(rows.first().getByLabel('Time')).toHaveValue('17:00');
  await expect(main(page)).toContainText('The outline does not say which year.');
  await expectAccessible(page);
  await expectNoSideScroll(page);
  await rows.first().getByLabel('Weight, %').fill('10');
  await expect(page.getByText('Adds up to 95%.')).toBeVisible();
  await page.getByRole('checkbox', { name: /^Include Tutorial participation/ }).uncheck();
  await page.getByRole('button', { name: 'Save 4' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'COMPX203' })).toBeVisible();
  await expect(page.getByText('4 added in COMPX203', { exact: true })).toBeVisible();
  // Reading it again finds what is already there.
  await itemMenu(page, 'COMPX203 Paper outline', 'Find assessments');
  await expect(page.getByText('Already saved, so this updates it.')).toHaveCount(4);
  expect(sent).toEqual([]);

  await signIn(page);
  await page.getByRole('button', { name: 'Read it with AI' }).click();
  await agree(page);
  await page.getByRole('button', { name: 'Read it now' }).click();
  await expect(page.getByText(/^AI found these/)).toBeVisible();
  expect(sent).toHaveLength(1);
});

test('first run can start from an outline', async ({ page }) => {
  await page.goto(`${SITE}/app/`);
  const picking = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Start from an outline' }).click();
  await (await picking).setFiles(outlinePdf());
  await expect(page.getByRole('heading', { level: 1, name: 'Read the outline' })).toBeVisible();
  await expect(main(page).getByRole('group')).toHaveCount(5);
  await expect(main(page).getByRole('link', { name: 'COMPX203', exact: true })).toBeVisible();
});

test.describe('with pretend answers from the network', () => {
  // The offline copy fetches for the page once it runs, and in Safari's engine that goes around these pretend
  // answers, to the real address. Nothing in a test may reach Google.
  test.use({ serviceWorkers: 'block' });

  test('when the day\'s share is used up, it says so and when it comes back', async ({ page }) => {
    await start(page, lecturePdf());
    await signIn(page);
    const resetsAt = Date.now() + 3_600_000;
    const allowance = { left: 0, limit: 400, resetsAt };
    await page.route('**/api/ai/status', (r) => r.fulfill({ json: { error: 'allowance_used', everyone: false, resetsAt, allowance } }));
    await ask(page, 'Which algorithm settles the closest vertex?');
    await expect(page.getByRole('heading', { name: 'You have used today\'s free AI' })).toBeVisible();
    await expect(main(page)).toContainText('starts again at');
    await page.goto(`${SITE}/app/settings#ai`);
    await expect(page.getByText('You have used today\'s free AI.')).toBeVisible();
    await page.unroute('**/api/ai/status');
    await page.reload();
    await expect(page.getByRole('progressbar', { name: 'Left of your free AI today' })).toHaveAttribute('aria-valuenow', '100');
    await expectAccessible(page);
  });

  test('a Gemini key stays on this device and goes only to Google', async ({ page }) => {
    await start(page, lecturePdf());
    const key = 'pretend-key-for-tests-0000';
    const toGoogle: { url: string; key: string | undefined; body: string }[] = [];
    const elsewhere: string[] = [];
    page.on('request', (r) => !r.url().startsWith('https://generativelanguage.googleapis.com/') && `${r.url()} ${r.postData() ?? ''} ${JSON.stringify(r.headers())}`.includes(key) && elsewhere.push(r.url()));
    await page.route('https://generativelanguage.googleapis.com/**', async (r) => {
      if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 200, headers: { 'Access-Control-Allow-Origin': SITE, 'Access-Control-Allow-Headers': 'content-type,x-goog-api-key' } });
      toGoogle.push({ url: r.request().url(), key: r.request().headers()['x-goog-api-key'], body: r.request().postData() ?? '' });
      const answer = { covered: true, parts: [{ text: 'It is Dijkstra.', sources: [{ source: 'S1', quote: 'settles the closest vertex first' }] }] };
      return r.fulfill({ headers: { 'Access-Control-Allow-Origin': SITE }, json: { status: 'completed', steps: [{ type: 'model_output', content: [{ type: 'text', text: JSON.stringify(answer) }] }] } });
    });
    await page.goto(`${SITE}/app/settings#ai`);
    await page.getByRole('button', { name: 'Add a key' }).click();
    await dialog(page).getByLabel('Key').fill(key);
    await expectAccessible(page);
    await dialog(page).getByRole('button', { name: 'Save key' }).click();
    await expect(page.getByRole('button', { name: 'Remove key' })).toBeVisible();
    await page.goto(`${SITE}/app/`);
    await ask(page, 'Which algorithm settles the closest vertex?');
    await agree(page);
    await expect(page.getByText('Tick this first.')).toBeVisible();
    await expectAccessible(page);
    await page.getByRole('checkbox', { name: /18 or older/ }).check();
    await agree(page);
    await expect(page.getByRole('article', { name: 'Answer' })).toContainText('It is Dijkstra.');
    expect(toGoogle.every((r) => r.key === key && !r.url.includes(key))).toBe(true);
    expect(JSON.parse(toGoogle.at(-1)!.body)).toMatchObject({ store: false });
    expect(elsewhere).toEqual([]);
    await page.goto(`${SITE}/app/settings#ai`);
    await page.getByRole('button', { name: 'Remove key' }).click();
    await expect(page.getByRole('button', { name: 'Add a key' })).toBeVisible();
  });
});
