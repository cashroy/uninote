import type { Database } from '@uninote/core';
import type { Page } from '@playwright/test';
import { DEV, expect, expectAccessible, expectNoSideScroll, firstRun, isPhone, test } from './helpers';
import { lecturePdf } from './samples';

test.describe.configure({ timeout: 45_000 });

const words = (page: Page) => page.getByRole('textbox', { name: 'Note', exact: true });
async function startNote(page: Page) {
  if (isPhone(page)) {
    await page.getByRole('button', { name: 'Add', exact: true }).click();
    await page.getByRole('dialog').getByRole('button', { name: /^Note/ }).click();
  } else await page.getByRole('button', { name: 'New note' }).click();
  await expect(page.getByRole('textbox', { name: 'Title' })).toBeFocused();
}

test('a note is written with shortcuts, saved, and found again', async ({ page }) => {
  await firstRun(page, ['COMPX203'], '4');
  await startNote(page);
  await page.keyboard.type('Graph search');
  await page.keyboard.press('Enter');
  await page.keyboard.type('# Big idea\nUse a **queue**. It costs $O(V + E)$ in total.\n[ ] Try exercise 4');
  await expect(words(page).getByRole('heading', { name: 'Big idea' })).toBeVisible();
  await expect(words(page).locator('strong')).toHaveText('queue');
  await expect(words(page).locator('.katex').first()).toBeVisible();
  await words(page).getByRole('checkbox').check();
  await expect(page.getByText('Saved', { exact: true })).toBeVisible();
  await expectAccessible(page);
  await expectNoSideScroll(page);
  await page.reload();
  await expect(words(page).getByRole('checkbox')).toBeChecked();
  await page.getByRole('button', { name: 'Back to COMPX203' }).click();
  await expect(page.getByRole('main').getByRole('link', { name: 'Graph search' })).toBeVisible();
});

test('nothing is lost when the tab closes straight after typing', async ({ page, context }) => {
  await firstRun(page, ['COMPX203']);
  await startNote(page);
  await page.keyboard.press('Enter');
  await page.keyboard.type('The very last words');
  const address = page.url();
  await page.close({ runBeforeUnload: true });
  const again = await context.newPage();
  await again.goto(address);
  await expect(words(again)).toHaveText('The very last words');
});

test('an empty note leaves nothing behind', async ({ page }) => {
  await firstRun(page, ['COMPX203']);
  await startNote(page);
  await page.getByRole('button', { name: 'Back to COMPX203' }).click();
  await expect(page.getByRole('main').getByRole('link', { name: 'Untitled note' })).toBeHidden();
});

test('a note sits beside a document, pinned to it', async ({ page }) => {
  await firstRun(page, ['COMPX203'], '5');
  await page.locator('input[aria-label="Files to add"]').first().setInputFiles(lecturePdf());
  await page.getByRole('region', { name: 'Files being added' }).getByRole('button', { name: 'Close' }).click();
  await page.getByRole('main').getByRole('link', { name: /Graph algorithms/ }).click();
  await page.getByRole('button', { name: 'Note beside this' }).click();
  await page.getByRole('textbox', { name: 'Title' }).fill('Beside');
  await words(page).click();
  await page.keyboard.type('Said in the lecture');
  if (!isPhone(page)) await expect(page.locator('.textLayer').first()).toBeVisible();
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Hide note' }).click();
  await expect(page.locator('.textLayer').first()).toBeVisible();
  await page.getByRole('button', { name: 'Back to COMPX203' }).click();
  await page.getByRole('main').getByRole('link', { name: 'Beside' }).click();
  await page.getByRole('button', { name: /^Show beside Week 5 Lecture/ }).click();
  await expect(words(page)).toHaveText('Said in the lecture');
  await expect(page.getByRole('heading', { level: 1, name: /Graph algorithms/ })).toBeVisible();
});

test('a conflict copy is compared and both can be kept', async ({ page }) => {
  // Making a conflict needs the database, which only development hands out.
  await page.goto(`${DEV}/app/`);
  await firstRunHere(page);
  const id = await page.evaluate(async () => {
    const { db } = (window as unknown as { uninoteDev: { db: Database } }).uninoteDev;
    const [paper] = await db.papers.list();
    const note = await db.notes.create({ title: 'Shared', body: 'Same line\n\nMine only', paperId: paper!.id });
    await db.notes.create({ body: 'Same line\n\nOther only', conflictOf: note.id });
    return (await db.items.create({ paperId: paper!.id, type: 'note', kind: 'note', title: 'Shared', noteId: note.id })).id;
  });
  await page.goto(`${DEV}/app/items/${id}`);
  await page.getByRole('button', { name: 'Compare' }).click();
  if (!isPhone(page)) await expect(page.locator('.differs')).toHaveText(['Mine only', 'Other only']);
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Keep both' }).click();
  await expect(page.getByText('edited in two places')).toBeHidden();
  await page.getByRole('button', { name: 'Back to COMPX203' }).click();
  await expect(page.getByRole('main').getByRole('link', { name: 'Shared (other version)' })).toBeVisible();
});

async function firstRunHere(page: Page) {
  await page.getByRole('textbox', { name: 'Paper 1' }).fill('COMPX203');
  await page.getByRole('button', { name: /^Start with/ }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'COMPX203' })).toBeVisible();
}
