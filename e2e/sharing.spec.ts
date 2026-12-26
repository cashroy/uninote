import type { Browser, Page } from '@playwright/test';
import { expect as within, expectAccessible, expectNoSideScroll, isPhone, test } from './helpers';

/** Sharing by link, with the real Worker code and a pretend store. See packages/sync/dev/serve.mjs. */
const SITE = `http://localhost:${process.env.UNINOTE_SYNC_PORT ?? '5182'}`;
const expect = within.configure({ timeout: 30_000 });
test.use({ actionTimeout: 30_000, permissions: [] });
test.beforeEach(({ browserName }) => test.setTimeout(browserName === 'webkit' ? 180_000 : 60_000));

const main = (page: Page) => page.getByRole('main');
const dialog = (page: Page) => page.getByRole('dialog');

async function start(page: Page, name = 'COMPX203') {
  await page.goto(`${SITE}/app/`);
  await page.getByRole('textbox', { name: 'Paper 1' }).fill(name);
  await page.getByLabel('Which week of classes is it?').selectOption('5');
  await page.getByRole('button', { name: /^Start with/ }).click();
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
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
async function writeCards(page: Page, name: string, text: string) {
  if (isPhone(page)) {
    await page.getByRole('button', { name: 'Add', exact: true }).click();
    await dialog(page).getByRole('button', { name: 'Flashcards' }).click();
  } else {
    await page.goto(`${page.url().replace(/\/$/, '')}/study`);
    await main(page).getByRole('button', { name: /cards/i }).first().click();
  }
  await dialog(page).getByRole('textbox', { name: 'Name' }).fill(name);
  await dialog(page).getByRole('textbox').last().fill(text);
  await dialog(page).getByRole('button', { name: /^Save/ }).click();
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
}
async function menu(page: Page, entry: string) {
  await page.getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('menuitem', { name: entry }).click();
}
async function makeLink(page: Page): Promise<string> {
  await dialog(page).getByRole('button', { name: 'Make the link' }).click();
  const field = dialog(page).getByRole('textbox', { name: 'Link' });
  await expect(field).toBeFocused();
  const link = await field.inputValue();
  expect(link).toMatch(/\/app\/shared#[\w-]{22}$/);
  await expectAccessible(page);
  await dialog(page).getByRole('button', { name: 'Done' }).click();
  return link;
}
const someoneElse = async (browser: Browser, page: Page) => (await browser.newContext({ viewport: page.viewportSize() })).newPage();

test('flashcards: shown in full, opened by someone without an account, and ended', async ({ page, browser }) => {
  const asked: string[] = [];
  page.on('request', (r) => asked.push(r.url()));
  await start(page);
  await signIn(page);
  await writeCards(page, 'Heaps', 'Where is the largest? :: At the root\nMine :: https://moodle.example.ac.nz/x?token=abc');
  await menu(page, 'Share a copy');
  const seen = dialog(page).getByRole('region', { name: 'Heaps' });
  await expect(seen).toContainText('At the root');
  await expect(seen).toContainText('[link removed]');
  await expect(dialog(page)).toContainText('Left out: 1 link');
  await expectAccessible(page);
  await expectNoSideScroll(page);
  const link = await makeLink(page);

  const other = await someoneElse(browser, page);
  other.on('request', (r) => asked.push(r.url()));
  await other.goto(link);
  await expect(other.getByRole('heading', { level: 1, name: 'Heaps' })).toBeVisible();
  await expect(main(other)).toContainText('Another person made this');
  await expect(main(other)).toContainText('At the root');
  await expect(main(other)).not.toContainText('token');
  await expectAccessible(other);
  await expectNoSideScroll(other);
  await other.getByRole('button', { name: 'Add to mine' }).click();
  await expectAccessible(other);
  await dialog(other).getByRole('button', { name: /^Add to a new/ }).click();
  await expect(dialog(other)).toContainText('Give it a name');
  await dialog(other).getByRole('textbox').fill('Algorithms');
  await dialog(other).getByRole('button', { name: /^Add to a new/ }).click();
  await expect(other).toHaveURL(/\/app\/items\//);
  await expect(other.getByText('2 cards', { exact: false }).first()).toBeVisible();
  await other.goto(`${SITE}/app/papers`);
  await expect(other.getByRole('link', { name: /Algorithms/ }).or(other.getByRole('heading', { name: 'Algorithms' })).first()).toBeVisible();

  await page.goto(`${SITE}/app/settings#sharing`);
  await page.getByRole('button', { name: 'End the link to Heaps' }).click();
  await expectAccessible(page);
  await dialog(page).getByRole('button', { name: 'End the link' }).click();
  await expect(page.getByText('You have not shared anything.')).toBeVisible();
  // The address differs only after the #, so this is a fresh start.
  await other.goto('about:blank');
  await expectMissing(other, link);

  // The code opens the copy, so it may never be part of an address that is sent anywhere.
  const code = link.split('#')[1]!;
  expect(asked.filter((u) => u.includes(code) && !u.includes('#'))).toEqual([]);
  expect(asked.some((u) => u.endsWith('/api/share/open'))).toBe(true);
  await other.context().close();
});

/** The browser logs the 404, which is the answer that is expected. */
async function expectMissing(page: Page, link: string) {
  await page.goto(link);
  await expect(page.getByRole('heading', { name: 'There is nothing here' })).toBeVisible();
  await expectAccessible(page);
}

test('the setup of a paper: classes only when asked, and it can be undone', async ({ page, browser }) => {
  await start(page);
  await signIn(page);
  await menu(page, 'Share the setup');
  await expect(dialog(page).getByRole('checkbox', { name: 'Tests and assignments' })).toBeChecked();
  await expect(dialog(page).getByRole('checkbox', { name: /^Class times/ })).not.toBeChecked();
  await expect(dialog(page)).toContainText('never shared');
  await expectAccessible(page);
  const link = await makeLink(page);

  await menu(page, 'Share the setup');
  await expect(dialog(page)).toContainText('You made a link to this on');
  await dialog(page).getByRole('button', { name: 'Cancel' }).click();

  const other = await someoneElse(browser, page);
  await start(other, 'STATS111');
  // The way in for the desktop app and for iPhones, where a link opens in the browser instead.
  if (isPhone(other)) await other.getByRole('button', { name: 'Add', exact: true }).click();
  else await other.evaluate((to) => location.assign(to), link);
  if (isPhone(other)) {
    await dialog(other).getByRole('button', { name: 'Something shared with you' }).click();
    await dialog(other).getByRole('textbox', { name: 'Link' }).fill('https://example.com');
    await dialog(other).getByRole('button', { name: 'Open' }).click();
    await expect(dialog(other)).toContainText('That is not a whole link');
    await dialog(other).getByRole('textbox', { name: 'Link' }).fill(link);
    await dialog(other).getByRole('button', { name: 'Open' }).click();
  }
  await expect(other.getByRole('heading', { level: 1, name: 'COMPX203' })).toBeVisible();
  await expectAccessible(other);
  // Whoever sees a shared copy can say that something is wrong with it.
  await other.getByText('Report this copy').click();
  await expect(other.getByRole('link', { name: 'uninote@cashroy.uk' })).toHaveAttribute('href', /^mailto:uninote@cashroy\.uk\?/);
  await other.getByRole('button', { name: 'Add to mine' }).click();
  await dialog(other).getByRole('button', { name: 'Add', exact: true }).click();
  await expect(other).toHaveURL(/\/app\/papers\//);
  await expect(other.getByRole('heading', { level: 1, name: 'COMPX203' })).toBeVisible();
  await other.getByRole('button', { name: 'Undo' }).click();
  await expect(other.getByRole('heading', { level: 1, name: 'Today' })).toBeVisible();
  await expect(async () => {
    await other.goto(`${SITE}/app/papers/all`);
    await within(main(other)).toContainText('STATS111');
    await within(main(other)).not.toContainText('COMPX203', { timeout: 1000 });
  }).toPass();
  await other.context().close();
});

test('without an account: it can be looked at, and signing in is offered', async ({ page }) => {
  await start(page);
  await menu(page, 'Share the setup');
  await expect(dialog(page)).toContainText('You need to be signed in');
  await dialog(page).getByRole('link', { name: 'Sign in to share' }).click();
  await expect(page.getByRole('heading', { name: 'Account and sync' })).toBeVisible();
});
