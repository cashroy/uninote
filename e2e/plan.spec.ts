import type { Page } from '@playwright/test';
import { expect, expectAccessible, expectNoSideScroll, firstRun, isPhone, test } from './helpers';

// Wednesday 10 March 2027, 8 am at the university. All calendars here are made up.
const NOW = new Date('2027-03-09T19:00:00Z');
test.use({ timezoneId: 'Pacific/Auckland' });
test.beforeEach(({ page }) => page.clock.install({ time: NOW }));

const main = (page: Page) => page.getByRole('main');
const quick = (page: Page) => main(page).getByRole('textbox', { name: 'Add a task or deadline' });
const tick = (page: Page, title: string) => main(page).getByRole('checkbox', { name: `${title}, done` });
/** What the message at the bottom says. It is also written once more, for screen readers. */
const toast = (page: Page) => page.locator('.u-toast__text').last();
async function add(page: Page, line: string) {
  await quick(page).fill(line);
  await quick(page).press('Enter');
  await expect(quick(page)).toHaveValue('');
}
const start = async (page: Page, ...names: string[]) => {
  await firstRun(page, names.length ? names : ['COMPX103', 'STATS111'], '2');
  await page.goto('/app/plan');
};

test('a deadline is read from plain words, shown first, then ticked and brought back', async ({ page }) => {
  await start(page);
  await quick(page).fill('COMPX103 essay due 3/4 5pm 20%');
  const read = main(page).locator('#quick-read');
  await expect(read).toContainText('Assignment Essay');
  await expect(read).toContainText('3 Apr');
  await expect(read).toContainText('5:00 pm');
  await expect(read).toContainText('20% of the grade');
  // 3/4 could be either way round, so the other one is a press away.
  await read.getByRole('button', { name: /^Use/ }).click();
  await expect(read).toContainText('4 Mar');
  await read.getByRole('button', { name: 'Change it back' }).click();
  await quick(page).press('Enter');
  await expect(main(page).getByRole('heading', { name: /^Later/ })).toBeVisible();

  await tick(page, 'Essay').click();
  await expect(toast(page)).toHaveText('Essay is done');
  await expect(tick(page, 'Essay')).toBeHidden();
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(tick(page, 'Essay')).toBeVisible();
  await page.reload();
  await main(page).getByRole('button', { name: 'Essay', exact: true }).click();
  await expect(page.getByLabel('Due date')).toHaveValue('2027-04-03');
  await expect(page.getByLabel('Weight (%)')).toHaveValue('20');
  await expectAccessible(page);
});

test('something that repeats makes the next one when it is ticked', async ({ page }) => {
  await start(page);
  await add(page, 'STATS111 quiz every Friday');
  await expect(main(page).getByText('Every Friday')).toBeVisible();
  await tick(page, 'Quiz').click();
  await expect(toast(page)).toHaveText(/Done\. The next one is/);
  await expect(tick(page, 'Quiz')).toHaveCount(1);
  await page.goto('/app/plan?view=month&date=2027-03-19');
  await expect(main(page).getByRole('heading', { name: 'Fri, 19 Mar' })).toBeVisible();
  await expect(tick(page, 'Quiz')).toBeVisible();
  // The one after is only shown, because it is not there to tick yet.
  await page.keyboard.press('Tab');
  await main(page).getByRole('button', { name: /^Friday 19 Mar/ }).focus();
  await page.keyboard.press('ArrowDown');
  await expect(main(page).getByRole('button', { name: /^Friday 26 Mar/ })).toBeFocused();
  await expect(main(page).getByText('Repeats on this day: Quiz')).toBeVisible();
});

test('weekly classes show in the week and on Today, and stop in a break', async ({ page }) => {
  await start(page);
  await page.goto('/app/plan?view=week');
  await main(page).getByRole('button', { name: 'New class' }).click();
  const dialog = page.getByRole('dialog', { name: 'New class' });
  await dialog.getByRole('checkbox', { name: 'Monday' }).check();
  await dialog.getByRole('checkbox', { name: 'Wednesday' }).check();
  await dialog.getByLabel('Ends').fill('08:00');
  await dialog.getByRole('button', { name: 'Add class' }).click();
  await expect(dialog.getByText('It has to end after it starts.')).toBeVisible();
  await dialog.getByLabel('Ends').fill('10:00');
  await dialog.getByLabel('Place').fill('Hall A');
  await dialog.getByRole('button', { name: 'Add class' }).click();
  await expect(main(page).getByRole('button', { name: /COMPX103.*Hall A/ })).toHaveCount(2);
  await expect(main(page).getByText('Week 2 of 12')).toBeVisible();

  await page.goto('/app/');
  await expect(main(page).getByRole('heading', { name: 'Classes today' })).toBeVisible();
  await expect(main(page).getByText(/^in (1 h|5\d min)/)).toBeVisible();
  await page.clock.fastForward('01:30:00');
  await expect(main(page).getByText('Now', { exact: true })).toBeVisible();

  await page.goto('/app/settings#breaks');
  await main(page).getByRole('button', { name: 'Add a break' }).click();
  await expect(main(page).getByLabel('Week of')).toHaveValue('2027-03-15');
  await page.goto('/app/plan?view=week&date=2027-03-17');
  await expect(main(page).getByText('Mid-term break: no classes')).toBeVisible();
  await expect(main(page).getByRole('button', { name: /Hall A/ })).toHaveCount(0);
  await page.goto('/app/plan?view=week&date=2027-03-24');
  await expect(main(page).getByText('Week 3 of 12')).toBeVisible();
  await expect(main(page).getByRole('button', { name: /Hall A/ })).toHaveCount(2);
});

test('grades say what is needed, let marks be tried, and use the letters chosen', async ({ page }) => {
  await firstRun(page, ['COMPX103'], '2');
  await page.goto(`${page.url()}/grades`);
  const work = async (title: string, weight: string, mark = '') => {
    await main(page).getByRole('button', { name: 'Add an assessment' }).click();
    const dialog = page.getByRole('dialog', { name: 'New assessment' });
    await dialog.getByLabel('What is it?').fill(title);
    await dialog.getByLabel('Weight (%)').fill(weight);
    await dialog.getByLabel('Your mark').fill(mark);
    await dialog.getByRole('button', { name: 'Add', exact: true }).click();
    await expect(dialog).toBeHidden();
  };
  await work('Test', '40', '70');
  await expect(main(page).getByText('The weights add up to 40%.')).toBeVisible();
  await work('Essay', '10');
  await work('Exam', '50');
  await main(page).getByLabel('Aiming for (%)').fill('80');
  await expect(main(page).getByText('You need 86.7% on average from here')).toBeVisible();
  await main(page).getByLabel('Try a mark for Essay, in percent').fill('90');
  await expect(main(page).getByText('You need 86% on Exam')).toBeVisible();
  await main(page).getByLabel('Aiming for (%)').fill('95');
  await expect(main(page).getByText('95% is out of reach')).toBeVisible();

  await main(page).getByRole('button', { name: 'Use letter grades' }).click();
  const dialog = page.getByRole('dialog', { name: 'Letter grades' });
  await dialog.getByLabel('Start from').selectOption({ index: 1 });
  await expectAccessible(page);
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog).toBeHidden();
  await main(page).getByLabel('Aiming for (%)').fill('80');
  await expect(main(page).getByText(/To finish on 80% \(A/)).toBeVisible();
  await page.reload();
  await expect(main(page).getByLabel('Aiming for (%)')).toHaveValue('80');
  await expect(main(page).getByText(/To finish on 80% \(A/)).toBeVisible();
  // The browser goes back to where it was. A button halfway under the header would count as too small.
  await page.evaluate(() => scrollTo(0, 0));
  await expectAccessible(page);
  await expectNoSideScroll(page);
});

test('the focus timer is right after a reload and after hours asleep', async ({ page }) => {
  await start(page);
  await add(page, 'COMPX103 essay due Friday');
  await page.goto('/app/');
  await expect(main(page).getByRole('heading', { name: 'Start with' })).toBeVisible();
  await main(page).getByRole('button', { name: 'Focus on this' }).click();
  await expect(main(page).getByLabel('Task (optional)').locator('option:checked')).toHaveText('Essay');
  await main(page).getByRole('button', { name: 'Start', exact: true }).click();
  await expect(main(page).getByRole('timer')).toHaveText(/^(25:00|24:5\d)$/);
  await expectAccessible(page);
  await page.clock.fastForward('10:00');
  await page.reload();
  await expect(main(page).getByRole('timer')).toHaveText(/^1[45]:\d\d$/);
  await main(page).getByRole('button', { name: 'Pause' }).click();
  await page.clock.fastForward('01:00:00');
  await main(page).getByRole('button', { name: 'Carry on' }).click();
  await expect(main(page).getByRole('timer')).toHaveText(/^1[45]:\d\d$/);
  await page.goto('/app/plan');
  await expect(page.getByRole('link', { name: 'Focus timer' })).toBeVisible();
  await page.clock.fastForward('08:00:00');
  await expect(toast(page)).toHaveText('Focus session done: 25 min');
  await page.goto('/app/focus');
  await expect(main(page).getByText('Today 25 min, this week 25 min')).toBeVisible();
  await expect(main(page).getByRole('listitem').filter({ hasText: 'Essay' })).toHaveCount(1);
});

const calendar = (...events: [uid: string, title: string, at: string][]) =>
  `BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//Moodle Pty Ltd//NONSGML Moodle Version 2024//EN\r\n${events
    .map(([uid, title, at]) => `BEGIN:VEVENT\r\nUID:${uid}@moodle.example.edu\r\nSUMMARY:${title}\r\nCATEGORIES:COMPX103-27A (HAM)\r\nDTSTART:${at}\r\nDTEND:${at}\r\nEND:VEVENT\r\n`).join('')}END:VCALENDAR\r\n`;
const LINK = 'https://moodle.example.edu/calendar/export_execute.php?userid=1&authtoken=abc&preset_what=all&preset_time=custom';

test.describe('with a pretend Moodle', () => {
  // In Safari's engine the offline worker makes the request itself, where a test cannot answer it.
  test.use({ serviceWorkers: 'block' });
  test('a Moodle calendar comes in once, moves with Moodle, and keeps what the student did', async ({ page }) => {
    let feed = calendar(['1', 'Essay is due', '20270319T040000Z'], ['2', 'Quiz 1 closes', '20270320T040000Z']);
    await page.route('**/api/ics', (route) => route.fulfill({ contentType: 'text/calendar', body: feed }));
    await firstRun(page, ['COMPX103'], '2');
    await page.goto('/app/settings#calendar');
    await main(page).getByLabel('Moodle calendar link').fill('https://moodle.example.edu/my/');
    await main(page).getByRole('button', { name: 'Connect' }).click();
    await expect(main(page).getByText('That is not a Moodle calendar link.')).toBeVisible();
    await expect(main(page).getByText(/stays on this device and does not sync/)).toBeVisible();
    await main(page).getByLabel('Moodle calendar link').fill(LINK);
    await main(page).getByRole('button', { name: 'Connect' }).click();
    await expect(toast(page)).toHaveText('2 added');
    await expect(main(page).getByText('Connected to moodle.example.edu')).toBeVisible();
    await expect(main(page)).not.toContainText('authtoken');
    await expectAccessible(page);
    await expectNoSideScroll(page);

    await page.goto('/app/plan');
    await expect(main(page).getByText('COMPX103').first()).toBeVisible();
    await tick(page, 'Quiz 1').click();
    await expect(tick(page, 'Quiz 1')).toBeHidden();
    await main(page).getByRole('button', { name: 'Essay', exact: true }).click();
    await page.getByLabel('What is it?').fill('History essay');
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(tick(page, 'History essay')).toBeVisible();

    feed = calendar(['1', 'Essay is due', '20270326T040000Z'], ['2', 'Quiz 1 closes', '20270320T040000Z']);
    await page.goto('/app/settings#calendar');
    await main(page).getByRole('button', { name: 'Check now' }).click();
    await expect(toast(page)).toHaveText('1 updated');
    await page.goto('/app/plan');
    await expect(main(page).getByRole('checkbox')).toHaveCount(1);
    await main(page).getByRole('button', { name: 'History essay', exact: true }).click();
    await expect(page.getByLabel('Due date')).toHaveValue('2027-03-26');
  });
});

test('a calendar file can be added and taken back, and the plan saved as one', async ({ page }) => {
  await firstRun(page, ['STATS111'], '2');
  await page.goto('/app/settings#calendar');
  const give = async (body: string) => {
    const picking = page.waitForEvent('filechooser');
    await main(page).getByRole('button', { name: 'Add a calendar file' }).click();
    await (await picking).setFiles({ name: 'mine.ics', mimeType: 'text/calendar', buffer: Buffer.from(body) });
  };
  await give('<!doctype html><script>alert(1)</script>');
  await expect(main(page).getByText('That is not a calendar file.')).toBeVisible();
  await give(calendar(['1', 'Essay is due', '20270319T040000Z']));
  await expect(toast(page)).toHaveText('1 added');
  await main(page).getByLabel('Where COMPX103-27A (HAM) goes').selectOption({ label: 'STATS111' });
  await expect(toast(page)).toHaveText('COMPX103-27A (HAM) is in STATS111');
  await page.goto('/app/plan');
  await expect(main(page).getByRole('listitem').filter({ hasText: 'Essay' })).toContainText('STATS111');
  const saving = page.waitForEvent('download');
  await main(page).getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Save as a calendar file' }).click();
  expect((await saving).suggestedFilename()).toBe('UniNote-plan.ics');
});

test('planning, grades and focus work with no network', async ({ page, context }) => {
  await firstRun(page, ['COMPX103'], '2');
  const paper = page.url();
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  await context.setOffline(true);
  await page.goto('/app/plan');
  await add(page, 'COMPX103 essay due tomorrow 5pm 30%');
  await page.goto('/app/');
  await expect(main(page).getByRole('link', { name: 'Essay' })).toBeVisible();
  await page.goto(`${paper}/grades`);
  await expect(main(page).getByRole('button', { name: 'Essay', exact: true })).toBeVisible();
  await page.goto('/app/focus');
  await main(page).getByRole('button', { name: 'Start', exact: true }).click();
  await expect(main(page).getByRole('timer')).toBeVisible();
});

test('a student in another country sees the times of their university', async ({ page }) => {
  await firstRun(page, ['COMPX103'], '2');
  await page.goto('/app/settings#calendar');
  const zone = main(page).getByLabel('Your university’s time zone');
  await zone.selectOption('Europe/London');
  await expect(zone).toHaveValue('Europe/London');
  // By the link, as a student would. Loading the page again can cut off the saving in Safari's engine.
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Plan', exact: true }).click();
  await expect(main(page).getByText(/Times are on London’s clock/)).toBeVisible();
  // It is still Tuesday evening there, and Wednesday morning here.
  await quick(page).fill('Essay due today 8pm');
  await expect(main(page).locator('#quick-read')).toContainText('Tue');
  await quick(page).press('Enter');
  await expect(main(page).getByRole('heading', { name: /^Today/ })).toBeVisible();
  await expect(main(page).getByText('8:00 pm')).toBeVisible();
});

for (const scheme of ['light', 'dark'] as const) {
  test(`plan views, focus and grades pass accessibility checks in ${scheme}`, async ({ page }) => {
    test.slow();
    await page.emulateMedia({ colorScheme: scheme });
    await start(page);
    await add(page, 'COMPX103 essay due Friday 5pm 20%');
    await add(page, 'STATS111 quiz every Monday 9am');
    await add(page, 'Buy a calculator');
    const paper = await main(page).page().evaluate(() => document.querySelector<HTMLAnchorElement>('a[href*="/papers/"]')?.pathname);
    for (const path of ['/app/plan', '/app/plan?view=week', '/app/plan?view=month', '/app/focus', '/app/', '/app/settings', ...(paper ? [`${paper}/grades`] : [])]) {
      await page.goto(path);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      await expectAccessible(page);
      await expectNoSideScroll(page);
    }
    if (isPhone(page)) return;
    await page.goto('/app/plan?view=week');
    await main(page).getByRole('button', { name: 'New class' }).click();
    await expectAccessible(page);
  });
}
