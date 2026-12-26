import { expect, expectAccessible, expectNoSideScroll, firstRun, isPhone, test } from './helpers';

test('first run names papers and opens the first one', async ({ page }) => {
  await firstRun(page, ['COMPX101', 'STATS111', 'MATHS101', 'PHILO102'], '6');
  await expect(page.getByText('Nothing in week 6 yet')).toBeVisible();
  if (!isPhone(page)) await expect(page.getByRole('navigation', { name: 'Papers' }).getByRole('link')).toHaveCount(4);
  await page.goto('/app/welcome');
  await page.goto('/app/');
  await expect(page.getByRole('heading', { level: 1, name: 'Today' })).toBeVisible();
});

test('first run can be skipped, and the word for a paper is used everywhere', async ({ page }) => {
  await page.goto('/app/');
  await page.getByRole('radio', { name: 'Modules' }).check();
  await page.getByRole('button', { name: 'Skip for now' }).click();
  await expect(page.getByRole('heading', { name: 'Add your modules' })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('button', { name: 'Add a module' })).toBeVisible();
});

test('adds, edits, reorders and archives a paper, and it is all there after a reload', async ({ page }) => {
  await firstRun(page, ['COMPX101']);
  if (isPhone(page)) {
    await page.getByRole('button', { name: 'Add', exact: true }).click();
    await page.getByRole('button', { name: 'New paper' }).click();
  } else {
    await page.getByRole('button', { name: 'New paper' }).click();
  }
  await page.getByRole('button', { name: 'Add paper' }).click();
  await expect(page.getByText('Give it a name, such as a code or a title.')).toBeVisible();
  await page.getByLabel('Name or code').fill('STATS111');
  await page.getByLabel('Name or code').press('Enter');
  await expect(page.getByRole('heading', { level: 1, name: 'STATS111' })).toBeVisible();

  await page.getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Edit paper' }).click();
  await page.getByLabel('Full title (optional)').fill('Statistics for Science');
  await page.getByRole('radio', { name: 'Violet' }).check();
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Statistics for Science').first()).toBeVisible();

  await page.goto('/app/papers/all');
  const names = page.getByRole('main').getByRole('listitem').getByRole('link');
  await expect(names).toHaveText(['COMPX101', 'STATS111']);
  await page.getByRole('button', { name: 'Move STATS111 up' }).click();
  await expect(names).toHaveText(['STATS111', 'COMPX101']);
  await page.reload();
  await expect(names).toHaveText(['STATS111', 'COMPX101']);

  await page.getByRole('button', { name: 'More for COMPX101' }).click();
  await page.getByRole('menuitem', { name: 'Archive' }).click();
  await expect(page.getByRole('heading', { name: 'Archived' })).toBeVisible();
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByRole('heading', { name: 'Archived' })).toBeHidden();
  await expect(names).toHaveText(['STATS111', 'COMPX101']);
});

test('opens and still works with no network', async ({ page, context }) => {
  await firstRun(page, ['COMPX101']);
  await page.evaluate(() => navigator.serviceWorker.ready);
  await expect.poll(() => page.evaluate(async () => (await Promise.all((await caches.keys()).map(async (k) => (await (await caches.open(k)).keys()).length))).reduce((a, b) => a + b, 0))).toBeGreaterThan(30);
  // The first visit is not controlled by the service worker. The next one is.
  await page.reload();
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole('heading', { level: 1, name: 'COMPX101' })).toBeVisible();
  // Through a link, because the address the app itself makes for Today has to work offline too.
  await page.getByRole('link', { name: 'Today' }).filter({ visible: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Today' })).toBeVisible();
  expect(new URL(page.url()).pathname).toBe('/app/');
  await page.reload();
  await expect(page.getByRole('heading', { level: 1, name: 'Today' })).toBeVisible();
  // A page that has not been visited yet still opens.
  await page.goto('/app/settings');
  await expect(page.getByRole('heading', { name: 'Storage' })).toBeVisible();
  await page.goto('/app/papers/all');
  await page.getByRole('main').getByRole('button', { name: 'New paper' }).click();
  await page.getByLabel('Name or code').fill('OFFLINE1');
  await page.getByRole('button', { name: 'Add paper' }).click();
  const added = page.getByRole('main').getByRole('link', { name: 'OFFLINE1' });
  await expect(added).toBeVisible();
  await page.reload();
  await expect(added).toBeVisible();
  expect(await page.evaluate(async () => (await document.fonts.load('700 15px "LT Superior"')).length)).toBe(1);
});

test('sync and the header icon failing to load does not stop the app', async ({ browser }) => {
  // Its own window, because browsers log every file that will not load, and that is the point here.
  const page = await (await browser.newContext({ viewport: { width: 1000, height: 800 }, serviceWorkers: 'block' })).newPage();
  let refused = 0;
  await page.route(/assets\/(Background|HeaderStatus)-/, (route) => {
    refused++;
    return route.abort();
  });
  await firstRun(page, ['COMPX101']);
  await expect.poll(() => refused).toBeGreaterThan(1);
  await page.getByRole('link', { name: 'Today' }).filter({ visible: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Today' })).toBeVisible();
});

test('settings change the theme and wording, and stay changed', async ({ page }) => {
  await firstRun(page, ['COMPX101']);
  await page.goto('/app/settings');
  await page.getByRole('radio', { name: 'Dark' }).check();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.getByLabel('What you call your classes').selectOption('course');
  await page.getByLabel('Week 1 starts').fill('2020-01-01');
  await page.getByLabel('Week 1 starts').blur();
  await expect(page.getByText('These weeks have finished.')).toBeVisible();
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(page.getByLabel('What you call your classes')).toHaveValue('course');
  await expect(page.getByRole('navigation', { name: isPhone(page) ? 'Main' : 'Courses' }).last()).toBeVisible();
});

test('an unknown address says so', async ({ page }) => {
  await firstRun(page, ['COMPX101']);
  for (const path of ['nowhere', 'papers/missing', 'items/missing']) {
    await page.goto(`/app/${path}`);
    await expect(page.getByRole('heading', { name: 'There is nothing at this address' })).toBeVisible();
  }
});

for (const scheme of ['light', 'dark'] as const) {
  test(`first run passes accessibility checks in ${scheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await page.goto('/app/');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expectAccessible(page);
    await expectNoSideScroll(page);
  });
  for (const screens of [['', 'plan', 'study'], ['papers', 'papers/all', 'settings']]) {
    test(`${screens.join(', ') || 'home'} pass accessibility checks in ${scheme}`, async ({ page }) => {
      test.slow();
      await page.emulateMedia({ colorScheme: scheme });
      await firstRun(page, ['COMPX101', 'STATS111'], '3');
      for (const path of screens) {
        await page.goto(`/app/${path}`);
        await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
        await expectAccessible(page);
        await expectNoSideScroll(page);
      }
    });
  }
}
