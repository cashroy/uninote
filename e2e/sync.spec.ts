import type { Browser, Page } from '@playwright/test';
import { expect as within, expectAccessible, expectNoSideScroll, isPhone, test as base } from './helpers';
import { lecturePdf } from './samples';
import { dark, draw, line, saved, startWriting } from './writing';

// Everything here talks to the pretend Google in packages/sync/dev/serve.mjs, never the real one.
const SITE = `http://localhost:${process.env.UNINOTE_SYNC_PORT ?? '5182'}`;
/** The same, from the live source, where the tests can reach the database. For what has no screen yet. */
const LIVE = `http://localhost:${process.env.UNINOTE_SYNC_DEV_PORT ?? '5184'}`;

/**
 * Leaving a page while it is uploading is normal. The next page sends the same file again, and Drive answers
 * 409 because it already has it. Reading a file that another device has just replaced gives a 404, and the next
 * look finds the new one. The browser logs both as errors, though the app expects them. The same goes for the speech
 * models, which Settings looks for: a copy made without `npm run models` does not have them.
 */
const test = base.extend({
  noErrors: async ({ page }, use) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => m.type() === 'error' && !(m.location().url.includes('/fake-google/') && /status of 40[49]/.test(m.text())) && !m.location().url.includes('/app/models/') && errors.push(m.text()));
    await use();
    within(errors).toEqual([]);
  },
});

// Playwright's WebKit on Windows takes seconds over each click once a second window is open, even a blank one.
const expect = within.configure({ timeout: 15_000 });
test.use({ actionTimeout: 15_000 });
test.beforeEach(({ browserName }) => test.setTimeout(browserName === 'webkit' ? 180_000 : 60_000));

const someone = () => `student-${Math.random().toString(36).slice(2, 10)}@example.com`;
const control = async (page: Page, body: object, site = SITE) =>
  (await (await page.request.post(`${site}/fake-google/control`, { data: body })).json()) as { tree: string[]; hidden: string[] };

/** Another browser with nothing in it. */
const another = async (browser: Browser, viewport?: { width: number; height: number }) =>
  (await browser.newContext(viewport ? { viewport } : {})).newPage();

async function start(page: Page, names: string[], site = SITE) {
  await page.goto(`${site}/app/`);
  for (const [i, name] of names.entries()) await page.getByRole('textbox', { name: `Paper ${i + 1}` }).fill(name);
  await page.getByRole('button', { name: /^Start with/ }).click();
  await expect(page.getByRole('heading', { level: 1, name: names[0]! })).toBeVisible();
}

const settings = async (page: Page, site = SITE) => {
  await page.goto(`${site}/app/settings#account`);
  await expect(page.getByRole('heading', { name: 'Account and sync' })).toBeVisible();
};

async function atGoogle(page: Page, email: string, { drive = true, go = 'Continue' } = {}) {
  await page.getByLabel('Email').fill(email);
  if (!drive) await page.getByRole('checkbox').uncheck();
  await page.getByRole('button', { name: go }).click();
}

const synced = (page: Page) => expect(page.getByText('Up to date')).toBeVisible();

async function signIn(page: Page, email: string, site = SITE) {
  await settings(page, site);
  await page.getByRole('button', { name: /^Sign in/ }).click();
  await atGoogle(page, email);
}

async function sync(page: Page) {
  await settings(page, new URL(page.url()).origin);
  await page.getByRole('button', { name: 'Sync now' }).click();
  await expect(page.getByText('Just now')).toBeVisible();
  await synced(page);
}

const expectPapers = async (page: Page, names: string[]) => {
  await page.goto(`${new URL(page.url()).origin}/app/papers/all`);
  await expect(page.getByRole('main').getByRole('listitem').getByRole('link')).toHaveText(names);
};

async function addPaper(page: Page, name: string) {
  await page.goto(`${new URL(page.url()).origin}/app/`);
  if (isPhone(page)) await page.getByRole('button', { name: 'Add', exact: true }).click();
  await page.getByRole('button', { name: 'New paper' }).click();
  await page.getByLabel('Name or code').fill(name);
  await page.getByLabel('Name or code').press('Enter');
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
}

test('two browsers end up with the same papers, including changes made offline', async ({ page, browser }) => {
  const email = someone();
  await start(page, ['COMPX101']);
  await signIn(page, email);
  await synced(page);

  // The other one is the other size.
  const second = await another(browser, isPhone(page) ? { width: 1440, height: 900 } : { width: 390, height: 844 });
  await second.goto(`${SITE}/app/`);
  await second.getByRole('button', { name: 'Already use UniNote? Sign in' }).click();
  await second.getByRole('button', { name: 'Sign in with Google' }).click();
  await atGoogle(second, email);
  await synced(second);
  await expectPapers(second, ['COMPX101']);

  await second.context().setOffline(true);
  await second.getByRole('button', { name: 'More for COMPX101' }).click();
  await second.getByRole('menuitem', { name: 'Edit', exact: true }).click();
  await second.getByLabel('Full title (optional)').fill('Introduction to Programming');
  await second.getByRole('button', { name: 'Save', exact: true }).click();
  await addPaper(page, 'STATS111');
  await sync(page);
  await second.context().setOffline(false);
  await sync(second);
  await sync(page);
  for (const p of [page, second]) {
    await expectPapers(p, ['COMPX101', 'STATS111']);
    await expect(p.getByText('Introduction to Programming')).toBeVisible();
  }
});

test('a lecture added in one browser opens in another, straight from Drive', async ({ page, browser }) => {
  const email = someone();
  await start(page, ['COMPX203']);
  if (isPhone(page)) {
    await page.getByRole('button', { name: 'Add', exact: true }).click();
    await page.getByRole('dialog').getByRole('button', { name: /^File/ }).click();
  }
  const picking = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: isPhone(page) ? 'Choose files or photos' : 'Add files' }).click();
  await (await picking).setFiles([lecturePdf()]);
  await expect(page.getByRole('region', { name: 'Files being added' }).getByRole('status')).toHaveText('Added 1 file');
  await signIn(page, email);
  await synced(page);

  const second = await another(browser, page.viewportSize()!);
  await second.goto(`${SITE}/app/`);
  await second.getByRole('button', { name: 'Already use UniNote? Sign in' }).click();
  await second.getByRole('button', { name: 'Sign in with Google' }).click();
  await atGoogle(second, email);
  await synced(second);
  const openIt = async () => {
    await second.goto(`${SITE}/app/papers/all`);
    await second.getByRole('main').getByRole('link', { name: 'COMPX203' }).click();
    await second.getByRole('main').getByRole('link', { name: 'Week 5 Lecture - Graph algorithms' }).first().click();
  };
  // No answer from Drive at first. It says so, and trying again works. The first browser leaves, so that it
  // does not meet the same trouble. Cut at the server, because in Safari's engine the offline worker hides requests.
  await page.goto('about:blank');
  await control(second, { email, cut: true });
  await openIt();
  await expect(second.getByRole('heading', { name: 'This file is not on this device' })).toBeVisible({ timeout: 60_000 });
  await control(second, { email, none: true });
  await second.getByRole('button', { name: 'Try again' }).click();
  await expect(second.locator('canvas').first()).toBeVisible();
  // Kept now, so it opens without a connection to Drive.
  await control(second, { email, cut: true });
  await openIt();
  await expect(second.locator('canvas').first()).toBeVisible();
});

test('two browsers write on the same page offline, and both end up with all of it and the picture', async ({ browser }, info) => {
  // Both in their own windows, because browsers log a lost connection as an error.
  const [page, second] = [await another(browser, info.project.use.viewport!), await another(browser, info.project.use.viewport!)];
  const email = someone();
  await start(page, ['COMPX101']);
  await startWriting(page);
  await draw(page, line(100, 200, 300, 210));
  await saved(page);
  const place = new URL(page.url()).pathname;
  await signIn(page, email);
  await synced(page);
  await second.goto(`${SITE}/app/`);
  await second.getByRole('button', { name: 'Already use UniNote? Sign in' }).click();
  await second.getByRole('button', { name: 'Sign in with Google' }).click();
  await atGoogle(second, email);
  await synced(second);

  const first = { x: 90, y: 190, width: 220, height: 30 };
  const [mine, theirs] = [{ x: 90, y: 270, width: 220, height: 20 }, { x: 90, y: 230, width: 220, height: 20 }];
  const open = async (p: Page) => {
    await p.goto(SITE + place);
    await expect.poll(() => dark(p, first)).toBeGreaterThan(100);
  };
  await open(page);
  await open(second);
  await control(page, { email, cut: true });
  for (let i = 0; i < 4; i++) await draw(page, line(100 + i * 50, 275, 140 + i * 50, 285));
  for (let i = 0; i < 4; i++) await draw(second, line(100 + i * 50, 235, 140 + i * 50, 245));
  await Promise.all([saved(page), saved(second)]);
  const board = await page.evaluate(() => {
    const canvas = Object.assign(document.createElement('canvas'), { width: 300, height: 200 });
    canvas.getContext('2d')!.fillRect(0, 0, 300, 200);
    return canvas.toDataURL('image/png').split(',')[1]!;
  });
  await page.locator('input[type="file"][accept^="image"]').setInputFiles({ name: 'board.png', mimeType: 'image/png', buffer: Buffer.from(board, 'base64') });
  const whole = { x: 0, y: 60, width: 390, height: 700 };
  await expect.poll(() => dark(page, whole)).toBeGreaterThan(5000);
  await saved(page);
  expect(await dark(second, mine)).toBe(0);
  expect(await dark(second, whole)).toBeLessThan(5000);

  await control(page, { email, none: true });
  await sync(page);
  await sync(second);
  await sync(page);
  expect((await control(page, { email })).tree).toEqual(['UniNote/Other files/Picture on a page.jpg']);
  for (const p of [page, second]) {
    await open(p);
    await expect.poll(() => dark(p, theirs)).toBeGreaterThan(100);
    await expect.poll(() => dark(p, whole)).toBeGreaterThan(5000);
  }
  await expect.poll(() => dark(second, whole)).toBe(await dark(page, whole));
  await Promise.all([page.context().close(), second.context().close()]);
});

test('an upload whose answer was lost is finished later, once', async ({ browser }) => {
  // Its own window, because browsers log a lost connection as an error.
  const page = await another(browser);
  const email = someone();
  await start(page, ['COMPX101']);
  await signIn(page, email);
  await synced(page);
  const count = async () => (await control(page, { email })).hidden.length;
  const before = await count();
  await control(page, { email, cutUploads: true });
  await addPaper(page, 'STATS111');
  await expect.poll(count).toBe(before + 1);
  // Leave while the app still thinks it failed.
  await page.goto(`${SITE}/app/papers/all`);
  await control(page, { email, none: true });
  await sync(page);
  expect(await count()).toBe(before + 1);
});

for (const scheme of ['light', 'dark'] as const) {
  test(`account screens are accessible in ${scheme}`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme });
    await start(page, ['COMPX101']);
    await settings(page);
    const look = async (name: string) => {
      await expectAccessible(page);
      await expectNoSideScroll(page);
      if (process.env.SHOTS && test.info().project.name !== 'iphone') await page.screenshot({ path: `${process.env.SHOTS}/${name}-${isPhone(page) ? 'phone' : 'computer'}-${scheme}.png` });
    };
    await look('signed-out');
    await signIn(page, someone());
    await synced(page);
    await look('signed-in');
    await page.getByRole('button', { name: 'Sign out' }).click();
    await look('sign-out');
    await page.getByRole('button', { name: 'Cancel' }).click();
    await page.getByRole('button', { name: 'Delete everything from Drive' }).click();
    await look('erase');
  });
}

test('says what happened when sign-in is cancelled or Drive is left unticked', async ({ page }) => {
  await start(page, ['COMPX101']);
  await settings(page);
  await page.getByRole('button', { name: 'Sign in with Google' }).click();
  await atGoogle(page, someone(), { go: 'Cancel' });
  await expect(page.getByText('Sign-in was cancelled. Nothing changed.')).toBeVisible();
  await page.getByRole('button', { name: 'Sign in with Google' }).click();
  await atGoogle(page, someone(), { drive: false });
  await expect(page.getByText('UniNote needs the Google Drive boxes ticked')).toBeVisible();
  // Reloading must not say it again.
  await page.reload();
  await expect(page.getByRole('button', { name: 'Sign in with Google' })).toBeVisible();
  await expect(page.getByText('UniNote needs the Google Drive boxes ticked')).toBeHidden();
  await expectPapers(page, ['COMPX101']);
});

test('asks before adding notes made here to an account that has its own', async ({ page, browser }) => {
  const email = someone();
  await start(page, ['COMPX101']);
  await signIn(page, email);
  await synced(page);

  const second = await another(browser);
  await start(second, ['STATS111']);
  await signIn(second, email);
  const dialog = second.getByRole('dialog', { name: 'Add these notes to your account?' });
  await expect(dialog).toContainText('this device has 1 paper made before you signed in');
  await expectAccessible(second);
  await dialog.getByRole('button', { name: 'Cancel sign-in' }).click();
  await expect(second.getByRole('button', { name: 'Sign in with Google' })).toBeVisible();
  await expectPapers(second, ['STATS111']);
  // Backing out here must not have signed the first browser out.
  await sync(page);

  await signIn(second, email);
  await dialog.getByRole('button', { name: 'Keep separate' }).click();
  await synced(second);
  await expectPapers(second, ['COMPX101']);
  await settings(second);
  await second.getByRole('button', { name: 'Open notes made without signing in' }).click();
  await expect(second.getByRole('heading', { level: 1, name: 'Today' })).toBeVisible();
  await expectPapers(second, ['STATS111']);

  await signIn(second, email);
  await dialog.getByRole('button', { name: 'Add them' }).click();
  await synced(second);
  await sync(page);
  for (const p of [page, second]) {
    await p.goto(`${SITE}/app/papers/all`);
    const links = p.getByRole('main').getByRole('listitem').getByRole('link');
    await expect(links).toHaveCount(2);
    expect((await links.allTextContents()).sort()).toEqual(['COMPX101', 'STATS111']);
  }
});

test('keeps two people on one computer apart', async ({ page }) => {
  const [alex, sam] = [someone(), someone()];
  await start(page, ['COMPX101']);
  await signIn(page, alex);
  await synced(page);
  await page.getByRole('button', { name: 'Sign out' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByText(`You are signed out. The notes on this device belong to ${alex}`)).toBeVisible();
  await expectPapers(page, ['COMPX101']);

  await signIn(page, sam);
  const dialog = page.getByRole('dialog', { name: 'These notes are someone else’s' });
  await expect(dialog).toContainText(alex);
  await dialog.getByRole('button', { name: `Open notes for ${sam}` }).click();
  await synced(page);
  await expectPapers(page, []);
  await addPaper(page, 'PHILO102');
  // Search reads the notes that are open, not the ones of whoever was here first.
  if (isPhone(page)) await page.getByRole('button', { name: 'Search' }).click();
  const box = page.getByRole('combobox', { name: 'Ask, find or drop a file' }).last();
  // The last row always offers to ask about whatever was typed.
  const found = page.getByRole('listbox', { name: 'Results' }).getByRole('option').filter({ hasNotText: /^Ask/ });
  await box.fill('PHILO102');
  await expect(found).toHaveText(['PHILO102']);
  await box.fill('COMPX101');
  await expect(found).toHaveCount(0);
  await sync(page);
  expect((await control(page, { email: alex })).hidden.length).toBeGreaterThan(0);

  await page.getByRole('button', { name: `Open ${alex}` }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Today' })).toBeVisible();
  await expectPapers(page, ['COMPX101']);
  await signIn(page, alex);
  await synced(page);
  await expectPapers(page, ['COMPX101']);
});

test('signing out can take the notes off this device, and they come back', async ({ page }) => {
  const email = someone();
  await start(page, ['COMPX101']);
  await signIn(page, email);
  await synced(page);
  await page.getByRole('button', { name: 'Sign out' }).click();
  await page.getByRole('radio', { name: /^Remove them/ }).check();
  await page.getByRole('dialog').getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByRole('heading', { name: 'What are you taking?' })).toBeVisible();
  await page.getByRole('button', { name: 'Already use UniNote? Sign in' }).click();
  await page.getByRole('button', { name: 'Sign in with Google' }).click();
  await atGoogle(page, email);
  await synced(page);
  await expectPapers(page, ['COMPX101']);
});

test('deletes everything from Drive only when sure, and keeps the notes here', async ({ page }) => {
  const email = someone();
  await start(page, ['COMPX101']);
  await signIn(page, email);
  await synced(page);
  await page.getByRole('button', { name: 'Delete everything from Drive' }).click();
  const button = page.getByRole('dialog').getByRole('button', { name: 'Delete from Drive' });
  await expect(button).toBeDisabled();
  await page.getByRole('checkbox', { name: 'I understand this cannot be undone' }).check();
  await button.click();
  await expect(page.getByRole('heading', { name: 'Sync is off' })).toBeVisible();
  expect((await control(page, { email })).hidden.filter((n) => /^(log|snapshot)-/.test(n))).toEqual([]);
  await expectPapers(page, ['COMPX101']);
  await settings(page);
  await page.getByRole('button', { name: 'Turn sync back on' }).click();
  await synced(page);
  expect((await control(page, { email })).hidden.some((n) => /^(log|snapshot)-/.test(n))).toBe(true);
});

test('says what is wrong in plain words, keeps working, and recovers', async ({ browser }) => {
  // Its own window: browsers log every refused request as an error, and refusals are the point here.
  const page = await another(browser);
  const email = someone();
  await start(page, ['COMPX101']);
  await signIn(page, email);
  await synced(page);

  await control(page, { email, status: 403, reason: 'storageQuotaExceeded' });
  await addPaper(page, 'STATS111');
  await settings(page);
  await expect(page.getByRole('heading', { name: 'Your Google Drive is full' })).toBeVisible();
  await expectAccessible(page);
  // Trying again while it is still full changes nothing. Once there is room, it recovers without being asked.
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByRole('heading', { name: 'Your Google Drive is full' })).toBeVisible();
  await control(page, { email, none: true });
  await page.reload();
  await synced(page);

  // As when testing mode ends a sign-in after seven days, or the person removes access themselves.
  await control(page, { email, revoke: true });
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Sign in again to keep syncing' })).toBeVisible();
  await page.goto(`${SITE}/app/`);
  await expect(page.getByRole('button', { name: 'Sign in again to keep syncing' })).toBeVisible();
  await expectPapers(page, ['COMPX101', 'STATS111']);
  await settings(page);
  await page.getByRole('main').getByRole('button', { name: 'Sign in again' }).click();
  await expect(page.getByLabel('Email')).toHaveValue(email);
  await atGoogle(page, email);
  await synced(page);
  await expectPapers(page, ['COMPX101', 'STATS111']);
});

interface Dev {
  db: { terms: { create(v: object): Promise<unknown>; list(): Promise<{ startDate: string }[]> }; notes: { create(v: object): Promise<{ id: string }>; update(id: string, v: object): Promise<unknown>; list(): Promise<{ body: string }[]> }; files: { list(): Promise<object[]> }; papers: { list(): Promise<{ id: string }[]> }; items: { create(v: object): Promise<unknown> } };
  files: { add(b: Blob, name: string): Promise<{ file: { id: string } }>; open(f: object): Promise<Blob | undefined>; read(f: object): Promise<Blob | undefined> };
}
declare const uninoteDev: Dev;

test('never throws away what is here because it looks empty', async ({ page, browser }) => {
  const email = someone();
  await start(page, ['COMPX101'], LIVE);
  await signIn(page, email, LIVE);
  await synced(page);

  const second = await another(browser);
  await second.goto(`${LIVE}/app/`);
  await second.getByRole('button', { name: 'Skip for now' }).click();
  await expect(second.getByRole('heading', { level: 1, name: 'Today' })).toBeVisible();
  // No papers, notes, files or tasks, but still something the student entered.
  await second.evaluate(() => uninoteDev.db.terms.create({ startDate: '2027-03-01' }));
  await signIn(second, email, LIVE);
  await second.getByRole('dialog').getByRole('button', { name: 'Add them' }).click();
  await synced(second);
  await expectPapers(second, ['COMPX101']);
  expect((await second.evaluate(() => uninoteDev.db.terms.list())).map((t) => t.startDate)).toEqual(['2027-03-01']);
});

test('keeps both versions of a note edited in two browsers, and files open in the other one', async ({ page, browser }) => {
  const email = someone();
  await start(page, ['COMPX101'], LIVE);
  const id = await page.evaluate(async () => {
    const { db, files } = uninoteDev;
    const [paper] = await db.papers.list();
    const { file } = await files.add(new Blob(['invented slides'], { type: 'application/pdf' }), 'Loops.pdf');
    await db.items.create({ paperId: paper!.id, type: 'file', title: 'Loops', fileId: file.id, week: 3 });
    return (await db.notes.create({ title: 'Loops', body: 'start', paperId: paper!.id })).id;
  });
  await signIn(page, email, LIVE);
  await synced(page);
  const { tree } = await control(page, { email }, LIVE);
  expect(tree.join('\n')).toMatch(/UniNote\/COMPX101\/Week 3\/Loops\.pdf/);

  const second = await another(browser);
  await second.goto(`${LIVE}/app/`);
  await second.getByRole('button', { name: 'Already use UniNote? Sign in' }).click();
  await second.getByRole('button', { name: 'Sign in with Google' }).click();
  await atGoogle(second, email);
  await synced(second);
  expect(await second.evaluate(async () => {
    const [file] = await uninoteDev.db.files.list();
    return [await uninoteDev.files.read(file!), await (await uninoteDev.files.open(file!))?.text()];
  })).toEqual([undefined, 'invented slides']);

  await page.evaluate((note) => uninoteDev.db.notes.update(note, { body: 'written on the computer' }), id);
  await second.evaluate((note) => uninoteDev.db.notes.update(note, { body: 'written on the phone' }), id);
  await sync(page);
  await sync(second);
  await sync(page);
  await sync(second);
  for (const p of [page, second]) {
    expect((await p.evaluate(() => uninoteDev.db.notes.list())).map((n) => n.body).sort()).toEqual(['written on the computer', 'written on the phone']);
  }
});
