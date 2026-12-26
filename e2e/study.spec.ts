import type { Page } from '@playwright/test';
import { expect as within, expectAccessible, expectNoSideScroll, firstRun, isPhone, seedDemo, test } from './helpers';
import { lecturePdf } from './samples';

/** Cards, questions, what you know and test prep. Only the last two tests need the Worker, with a pretend Google and AI. */
const SITE = `http://localhost:${process.env.UNINOTE_SYNC_PORT ?? '5182'}`;
const expect = within.configure({ timeout: 15_000 });
test.use({ actionTimeout: 15_000 });
test.beforeEach(({ browserName }) => test.setTimeout(browserName === 'webkit' ? 180_000 : 60_000));

const main = (page: Page) => page.getByRole('main');
const dialog = (page: Page) => page.getByRole('dialog');
const next = (page: Page) => page.getByRole('region', { name: 'Do this next' });
const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' });
const studyTab = (page: Page) => main(page).getByRole('link', { name: 'Study', exact: true }).click();

async function writeCards(page: Page, text: string, name: string) {
  await button(page, 'Write cards').click();
  await dialog(page).getByRole('textbox', { name: 'Name' }).fill(name);
  await dialog(page).getByRole('textbox', { name: /^Cards/ }).fill(text);
  await dialog(page).getByRole('button', { name: /^Save \d/ }).click();
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
}
/** Shows the answer and gives it, by tapping on a phone and with the keyboard on a computer. */
async function answer(page: Page, rating: 'Forgot' | 'Good' | 'Easy') {
  if (isPhone(page)) {
    await button(page, /^Show answer/).tap();
    await button(page, new RegExp(`^${rating}\\s*, back in`)).tap();
  } else {
    await expect(button(page, /^Show answer/)).toBeVisible();
    await page.keyboard.press('Space');
    await expect(button(page, /^Good\s*, back in/)).toBeVisible();
    await page.keyboard.press({ Forgot: '1', Good: '3', Easy: '4' }[rating]);
  }
}
async function addQuestion(page: Page, q: { prompt: string; options?: string[]; answer?: string; why?: string }) {
  await button(page, 'Add a question').click();
  if (q.answer) {
    await dialog(page).getByRole('radio', { name: 'Short answer' }).check();
    await dialog(page).getByRole('textbox', { name: 'Answer', exact: true }).fill(q.answer);
  }
  await dialog(page).getByRole('textbox', { name: 'Question' }).fill(q.prompt);
  for (const [i, o] of (q.options ?? []).entries()) await dialog(page).getByRole('textbox', { name: `Option ${i + 1}` }).fill(o);
  if (q.why) await dialog(page).getByRole('textbox', { name: 'Why' }).fill(q.why);
  await dialog(page).getByRole('button', { name: 'Save' }).click();
  await expect(dialog(page)).toHaveCount(0);
}
async function writeQuestions(page: Page, name: string) {
  await button(page, 'Write questions').click();
  await dialog(page).getByRole('textbox', { name: 'Name' }).fill(name);
  await dialog(page).getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
  await addQuestion(page, { prompt: 'What does a queue give back first?', options: ['What came first', 'What came last'], why: 'It is a line of people.' });
  await addQuestion(page, { prompt: 'What does a stack give back first?', options: ['What came last', 'What came first'] });
  await addQuestion(page, { prompt: 'What is a heap?', answer: 'A tree where parents come before children' });
}

test('cards: written by hand, gone over, undone, left halfway and picked up again', async ({ page }) => {
  await firstRun(page, ['COMPX101'], '5');
  await studyTab(page);
  await expect(page.getByRole('heading', { name: 'Nothing to study yet' })).toBeVisible();
  await expectAccessible(page);
  await writeCards(page, 'mitosis :: two identical cells\nslope of $x^2$ :: $2x$\nQ: What is a heap?\nA: A tree', 'Cell words');
  await expect(main(page).getByText('3 cards to go over')).toBeVisible();
  // The maths is laid out, not shown as typed.
  await expect(main(page).locator('.katex').first()).toBeVisible();
  await button(page, 'Add a card').click();
  await dialog(page).getByRole('textbox', { name: 'Front' }).fill('osmosis');
  await dialog(page).getByRole('textbox', { name: 'Back' }).fill('water through a membrane');
  await dialog(page).getByRole('button', { name: 'Add card' }).click();
  await expect(dialog(page).getByRole('status')).toContainText('1 card added');
  await expectAccessible(page);
  await dialog(page).getByRole('button', { name: 'Done' }).click();

  await button(page, 'Edit card 4').click();
  await dialog(page).getByRole('textbox', { name: 'Back' }).fill('water through a thin skin');
  await dialog(page).getByRole('button', { name: 'Save' }).click();
  await expect(main(page).getByText('water through a thin skin')).toBeVisible();

  await main(page).getByRole('link', { name: 'Start' }).click();
  await expect(page.getByText('4 left')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Question' })).toHaveText('mitosis');
  await expect(page.getByText('two identical cells')).toHaveCount(0);
  await expectAccessible(page);
  await answer(page, 'Easy');
  await expect(page.getByText('3 left')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Question' })).not.toHaveText('mitosis');
  if (isPhone(page)) await button(page, 'Undo the last answer').click();
  else await page.keyboard.press('z');
  await expect(page.getByText('4 left')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Answer' })).toHaveText('two identical cells');
  await expectAccessible(page);
  await expectNoSideScroll(page);
  await button(page, /^Easy\s*, back in/).click();
  await expect(page.getByText('3 left')).toBeVisible();

  // Nothing is lost by going away in the middle, even by closing the page.
  await page.reload();
  await expect(page.getByText('3 left')).toBeVisible();
  await answer(page, 'Forgot');
  await answer(page, 'Easy');
  await answer(page, 'Easy');
  // The forgotten one comes back before the end.
  await expect(page.getByText('1 left')).toBeVisible();
  await answer(page, 'Easy');
  await expect(page.getByRole('heading', { name: 'That is all of them' })).toBeVisible();
  await expect(main(page)).toContainText('forgot 1 at first');
  await expectAccessible(page);
  await button(page, 'Done').click();
  await expect(main(page).getByText('Nothing is due')).toBeVisible();

  await page.goto('/app/study');
  await expect(next(page)).toContainText('Nothing is due');
  await expectAccessible(page);
  await expectNoSideScroll(page);
});

test('questions: marked at once, left and picked up again, then only the missed ones', async ({ page }) => {
  await firstRun(page, ['COMPX101'], '5');
  await studyTab(page);
  await writeQuestions(page, 'Structures');
  // Reading them through does not give the answers away.
  await expect(main(page).getByText('A tree where parents come before children')).toHaveCount(0);
  await button(page, 'Show answers').click();
  await expect(main(page).getByText('A tree where parents come before children')).toBeVisible();
  await button(page, 'Start').click();

  await expect(page.getByText('Question 1 of 3')).toBeVisible();
  await expectAccessible(page);
  await main(page).getByRole('button', { name: /What came last/ }).click();
  await expect(main(page).getByText('Not right')).toBeVisible();
  await expect(main(page).getByText('The right answer')).toBeVisible();
  await expect(main(page).getByText('It is a line of people.')).toBeVisible();
  await expectAccessible(page);
  if (isPhone(page)) await button(page, 'Next question').click();
  else await page.keyboard.press('Enter');
  await expect(page.getByText('Question 2 of 3')).toBeVisible();
  await main(page).getByRole('button', { name: /What came last/ }).click();
  await expect(main(page).getByText('Right', { exact: true })).toBeVisible();
  await button(page, 'Next question').click();
  await main(page).getByRole('textbox', { name: 'Your answer' }).fill('A sorted tree');
  await expect(main(page).getByRole('textbox', { name: 'Your answer' })).toHaveValue('A sorted tree');
  // Let the draft reach the disk before going away.
  await page.waitForTimeout(300);

  await page.goto('/app/study');
  await expect(next(page)).toContainText('You answered 2 of 3');
  await next(page).getByRole('button', { name: 'Carry on' }).click();
  await expect(main(page).getByRole('textbox', { name: 'Your answer' })).toHaveValue('A sorted tree');
  await button(page, 'Compare with the answer').click();
  await expect(main(page)).toContainText('A tree where parents come before children');
  await expectAccessible(page);
  await expectNoSideScroll(page);
  await button(page, 'I had it').click();
  await button(page, 'See how it went').click();
  await expect(main(page).getByText('2 of 3 right')).toBeVisible();
  await expectAccessible(page);
  await expectNoSideScroll(page);

  await button(page, 'Practise the one you missed').click();
  await expect(page.getByText('Question 1 of 1')).toBeVisible();
  await main(page).getByRole('button', { name: /What came first/ }).click();
  await button(page, 'See how it went').click();
  await expect(main(page).getByText('1 of 1 right')).toBeVisible();
  await button(page, 'Done').click();
  await page.goto('/app/study');
  await expect(next(page)).toContainText('Nothing is due');
});

test('test prep: what it covers, a plan by day, missing cards, and practice under time', async ({ page }) => {
  await seedDemo(page);
  const site = new URL(page.url()).origin;
  await page.getByRole('link', { name: /^Get ready for Test 1/ }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Test 1' })).toBeVisible();
  await button(page, 'Choose what it covers').click();
  await dialog(page).getByRole('button', { name: 'Choose all of week 5' }).click();
  await dialog(page).getByRole('checkbox', { name: 'Confidence intervals' }).check();
  // A past paper is for practice, and is not a topic.
  await expect(dialog(page).getByText('Practice test A')).toHaveCount(0);
  await expectAccessible(page);
  await dialog(page).getByRole('button', { name: 'Save' }).click();

  await expect(next(page)).toContainText('The normal distribution');
  const days = page.getByRole('region', { name: 'Day by day' });
  await expect(days.getByRole('listitem')).toHaveCount(9);
  await expect(days.getByRole('listitem').nth(7)).toContainText('Practise under time');
  await expect(days.getByRole('listitem').last()).toContainText('Go over what went wrong');
  await expect(page.getByRole('region', { name: 'Past papers' })).toContainText('Practice test A');
  await expectAccessible(page);
  await expectNoSideScroll(page);

  await button(page, 'More for The normal distribution').click();
  await page.getByRole('menuitem', { name: 'Write questions' }).click();
  await dialog(page).getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Practice questions: The normal distribution' })).toBeVisible();
  await addQuestion(page, { prompt: 'Is the curve symmetric?', options: ['Yes', 'No'] });
  await addQuestion(page, { prompt: 'What is the middle called?', answer: 'The mean' });
  await button(page, /^Back to/).click();
  await expect(next(page)).toContainText('2 questions');
  await days.getByRole('checkbox', { name: 'The normal distribution' }).check();
  await expect(next(page)).toContainText('That is today done');

  await button(page, 'Set it up').click();
  await dialog(page).getByRole('combobox', { name: 'Time' }).selectOption('5');
  await expectAccessible(page);
  await dialog(page).getByRole('button', { name: 'Start the clock' }).click();
  await expect(page.getByRole('timer')).toHaveText(/^4:5\d$/);
  await expectAccessible(page);
  await expectNoSideScroll(page);
  for (let i = 0; i < 2; i++) {
    const text = main(page).getByRole('textbox', { name: 'Your answer' });
    await expect(page.getByText(`Question ${i + 1} of 2`)).toBeVisible();
    if (await main(page).getByRole('radio').count()) await main(page).getByRole('radio', { name: 'Yes' }).check();
    else await text.fill('The mean');
    if (!i) await button(page, 'Next question').click();
  }
  // No marks until the end.
  await expect(main(page).getByText('Right', { exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Hand in', exact: true }).last().click();
  await dialog(page).getByRole('button', { name: 'Hand in' }).click();
  await expect(main(page).getByText('1 of 2 right so far')).toBeVisible();
  await button(page, 'I had it').click();
  await expect(main(page).getByText('2 of 2 right')).toBeVisible();
  await expectAccessible(page);

  await page.goto(`${site}/app/`);
  await expect(page.getByRole('link', { name: /^Get ready for Test 1/ })).toBeVisible();
  await expect(main(page).getByText('Today is done')).toBeVisible();
});

test('a timed sitting ends by itself, also while the app was closed', async ({ page }) => {
  await page.clock.install();
  await firstRun(page, ['COMPX101'], '5');
  await studyTab(page);
  await writeQuestions(page, 'Structures');
  await page.goto('/app/study');
  await button(page, 'Add a test').click();
  await dialog(page).getByRole('textbox', { name: 'What is it?' }).fill('Midterm');
  await dialog(page).getByRole('combobox', { name: 'Paper' }).selectOption({ label: 'COMPX101' });
  await dialog(page).getByRole('button', { name: 'Add task' }).click();
  await button(page, 'Choose what it covers').click();
  await dialog(page).getByRole('checkbox', { name: 'Structures' }).check();
  await dialog(page).getByRole('button', { name: 'Save' }).click();
  await expect(next(page)).toContainText('When is it?');
  await button(page, 'Set it up').click();
  await dialog(page).getByRole('combobox', { name: 'Time' }).selectOption('5');
  await dialog(page).getByRole('button', { name: 'Start the clock' }).click();
  await expect(page.getByRole('timer')).toBeVisible();
  const address = page.url();
  await page.goto('/app/study');
  await expect(next(page)).toContainText('The clock is running');
  await page.clock.fastForward('06:00');
  await page.goto(address);
  await expect(main(page).getByText('0 of 3 right')).toBeVisible();
  await expect(main(page)).toContainText('3 not answered');
});

for (const scheme of ['light', 'dark'] as const) {
  test(`study screens are accessible in ${scheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
    await firstRun(page, ['COMPX101'], '5');
    await studyTab(page);
    await writeCards(page, 'a :: b\nc :: d', 'Letters');
    await page.goto('/app/study');
    await expect(next(page)).toContainText('2 cards to go over');
    await expectAccessible(page);
    await page.goto('/app/');
    await expect(page.getByRole('link', { name: '2 cards to go over' })).toBeVisible();
    await expectAccessible(page);
    await page.getByRole('link', { name: '2 cards to go over' }).click();
    await button(page, /^Show answer/).click();
    await expectAccessible(page);
    await page.goto('/app/settings#study');
    await page.getByRole('combobox', { name: 'New cards a day' }).selectOption('0');
    // The choice shows at once and is saved a moment later. After a second it would go back if it was not.
    await page.waitForTimeout(1200);
    await expect(page.getByRole('combobox', { name: 'New cards a day' })).toHaveValue('0');
    await page.goto('/app/study/cards');
    await expect(main(page)).toContainText('2 new cards are kept for later days');
    await button(page, 'Start 2 more new cards').click();
    await expect(page.getByText('2 left')).toBeVisible();
  });
}

test.describe('with a pretend Google and AI', () => {
  async function atGoogle(page: Page, email: string) {
    await page.getByLabel('Email').fill(email);
    await button(page, 'Continue').click();
    await expect(page.getByText('Up to date')).toBeVisible();
  }
  async function start(page: Page, email: string) {
    await page.goto(`${SITE}/app/`);
    await page.getByRole('textbox', { name: 'Paper 1' }).fill('COMPX203');
    await button(page, /^Start with/).click();
    await expect(page.getByRole('heading', { level: 1, name: 'COMPX203' })).toBeVisible();
    await page.goto(`${SITE}/app/settings#account`);
    await button(page, /^Sign in/).click();
    await atGoogle(page, email);
    await page.goto(`${SITE}/app/study`);
  }
  async function sync(page: Page) {
    await page.goto(`${SITE}/app/settings#account`);
    await button(page, 'Sync now').click();
    await expect(page.getByText('Just now')).toBeVisible();
    await expect(page.getByText('Up to date')).toBeVisible();
  }
  const someone = () => `student-${Math.random().toString(36).slice(2, 10)}@example.com`;
  const pickPaper = (page: Page) => dialog(page).getByRole('button', { name: 'COMPX203' }).click();

  test('AI compares a short answer only when asked, and the student gives the mark', async ({ page }) => {
    const sent: string[] = [];
    page.on('request', (r) => r.url().endsWith('/api/ai/generate') && sent.push(r.postData() ?? ''));
    await start(page, someone());
    await button(page, 'Write questions').click();
    await pickPaper(page);
    await dialog(page).getByRole('textbox', { name: 'Name' }).fill('Heaps');
    await dialog(page).getByRole('button', { name: 'Continue' }).click();
    await addQuestion(page, { prompt: 'What is a heap?', answer: 'A tree where parents come before children' });
    await button(page, 'Start').click();
    await main(page).getByRole('textbox', { name: 'Your answer' }).fill('Some tree with parents');
    await button(page, 'Compare with the answer').click();
    await button(page, 'Ask AI to compare them').click();
    await expect(dialog(page).getByRole('heading', { name: 'Before anything is sent' })).toBeVisible();
    expect(sent).toEqual([]);
    await button(page, 'Agree and continue').click();
    await expect(dialog(page).getByRole('heading', { name: 'The AI thinks you had part of it' })).toBeVisible();
    await expectAccessible(page);
    expect(sent).toHaveLength(1);
    await dialog(page).getByRole('button', { name: 'Close' }).last().click();
    // It is only an opinion: nothing is marked until the student says so.
    await button(page, 'Not quite').click();
    await expect(main(page).getByText('Not right')).toBeVisible();
    expect(sent).toHaveLength(1);
  });

  test('questions follow the style of a past paper, but are never about it', async ({ page }) => {
    const sent: string[] = [];
    page.on('request', (r) => r.url().endsWith('/api/ai/generate') && sent.push(r.postData() ?? ''));
    await start(page, someone());
    const files = [lecturePdf(), { name: 'Past exam 2025.md', mimeType: 'text/markdown', buffer: Buffer.from('# Past exam\n\nExplain in one line why zebras graze.') }];
    await page.goto(`${SITE}/app/papers`);
    await page.locator('input[aria-label="Files to add"]').first().setInputFiles(files);
    await expect(page.getByRole('region', { name: 'Files being added' }).getByRole('status')).toHaveText('Added 2 files');
    await page.goto(`${SITE}/app/study`);
    await button(page, 'Add a test').click();
    await dialog(page).getByRole('textbox', { name: 'What is it?' }).fill('Midterm');
    await dialog(page).getByRole('combobox', { name: 'Paper' }).selectOption({ label: 'COMPX203' });
    await dialog(page).getByRole('button', { name: 'Add task' }).click();
    await button(page, 'Choose what it covers').click();
    await dialog(page).getByRole('checkbox', { name: 'Week 5 Lecture - Graph algorithms' }).check();
    await expect(dialog(page).getByText('Past exam 2025')).toHaveCount(0);
    await dialog(page).getByRole('button', { name: 'Save' }).click();
    await button(page, 'Make questions like it').click();
    await dialog(page).getByRole('button', { name: 'Continue' }).click();
    await button(page, 'Agree and continue').click();
    await expect(dialog(page).getByRole('combobox', { name: 'In the style of' }).locator('option:checked')).toHaveText('Past exam 2025');
    await expectAccessible(page);
    await dialog(page).getByRole('button', { name: 'Make practice questions' }).click();
    await dialog(page).getByRole('button', { name: 'Save' }).click();
    await expect(page.getByRole('heading', { level: 1, name: /^Practice questions/ })).toBeVisible();
    expect(sent).toHaveLength(1);
    expect(sent[0]).toContain('zebras');
    expect(sent[0]).toContain('are a past paper');
    await expect(main(page).getByRole('link', { name: /^Past exam/ })).toHaveCount(0);
    await expect(main(page).getByRole('link', { name: /^Week 5 Lecture/ }).first()).toBeVisible();
  });

  test('two browsers go over the same cards offline, and no answer is lost', async ({ browser, page: shape }) => {
    const email = someone();
    // Both go offline, which the browser logs as an error, so neither is the page that is watched for those.
    const viewport = shape.viewportSize()!;
    const open = async () => (await browser.newContext({ viewport })).newPage();
    const page = await open();
    await start(page, email);
    await button(page, 'Write cards').click();
    await pickPaper(page);
    await dialog(page).getByRole('textbox', { name: 'Name' }).fill('Letters');
    await dialog(page).getByRole('textbox', { name: /^Cards/ }).fill('a :: 1\nb :: 2\nc :: 3');
    await dialog(page).getByRole('button', { name: 'Save 3 cards' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Letters' })).toBeVisible();
    await sync(page);

    const second = await open();
    await second.goto(`${SITE}/app/`);
    await button(second, 'Already use UniNote? Sign in').click();
    await button(second, 'Sign in with Google').click();
    await atGoogle(second, email);

    // The first goes over all of them, and the second only the first card, without hearing of each other.
    for (const p of [page, second]) {
      await p.goto(`${SITE}/app/study/cards`);
      await expect(p.getByText('3 left')).toBeVisible();
      await p.context().setOffline(true);
    }
    for (let i = 0; i < 3; i++) {
      await answer(page, 'Easy');
      if (i < 2) await expect(page.getByText(`${2 - i} left`)).toBeVisible();
    }
    await expect(page.getByRole('heading', { name: 'That is all of them' })).toBeVisible();
    await answer(second, 'Easy');
    await expect(second.getByText('2 left')).toBeVisible();
    for (const p of [page, second]) await p.context().setOffline(false);
    await sync(page);
    await sync(second);
    await sync(page);
    for (const p of [page, second]) {
      await p.goto(`${SITE}/app/study`);
      await expect(next(p)).toContainText('Nothing is due');
      await expect(main(p)).toContainText('3 cards');
    }
    await Promise.all([page, second].map((p) => p.context().close()));
  });
});
