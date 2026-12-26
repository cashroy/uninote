import { DEV, expect, expectAccessible, expectNoSideScroll, isPhone, seedDemo, test } from './helpers';

test.describe('UI kit', () => {
  test.beforeEach(async ({ page }) => {
    await seedDemo(page);
    await page.goto(`${DEV}/app/dev/ui`);
    await expect(page.getByRole('heading', { name: 'UI kit' })).toBeVisible();
  });

  for (const scheme of ['light', 'dark'] as const) {
    test(`passes accessibility checks in ${scheme}`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await expectAccessible(page);
      await expectNoSideScroll(page);
      await page.getByRole('button', { name: 'Open dialog' }).click();
      await expectAccessible(page);
    });
  }

  test('dialog takes focus, closes with Escape and gives focus back', async ({ page }) => {
    const opener = page.getByRole('button', { name: 'Open dialog' });
    await opener.focus();
    await page.keyboard.press('Enter');
    const dialog = page.getByRole('dialog', { name: 'Rename note' });
    await expect(dialog.getByLabel('Name')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(opener).toBeFocused();
    await opener.click();
    await page.mouse.click(5, 5);
    await expect(dialog).toBeHidden();
  });

  test('menu sits by its button and works by keyboard', async ({ page }) => {
    const button = page.getByRole('button', { name: 'Open menu' });
    await button.focus();
    await page.keyboard.press('Enter');
    const menu = page.getByRole('menu');
    // A page that has only just opened may still go back to its top, which takes the button off the screen.
    await expect(async () => {
      await button.scrollIntoViewIfNeeded();
      const [m, b] = [(await menu.boundingBox())!, (await button.boundingBox())!];
      expect(Math.abs(m.x - b.x)).toBeLessThan(isPhone(page) ? 60 : 4);
      expect(Math.min(Math.abs(m.y - (b.y + b.height)), Math.abs(m.y + m.height - b.y))).toBeLessThan(12);
    }).toPass({ timeout: 3_000 });
    await expect(page.getByRole('menuitem', { name: 'Edit' })).toBeFocused();
    await page.keyboard.press('ArrowUp');
    await expect(page.getByRole('menuitem', { name: 'Archive' })).toBeFocused();
    await page.keyboard.press('e');
    await expect(page.getByRole('menuitem', { name: 'Edit' })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(menu).toBeHidden();
    await expect(button).toBeFocused();
  });

  test('tabs and segments work with arrow keys', async ({ page }) => {
    await page.getByRole('tab', { name: 'Tab one' }).focus();
    await page.keyboard.press('ArrowRight');
    await expect(page.getByRole('tab', { name: 'Tab two' })).toBeFocused();
    await expect(page.getByRole('tabpanel')).toHaveText('Content of tab two.');
    await page.getByRole('radio', { name: 'List' }).focus();
    await page.keyboard.press('ArrowRight');
    await expect(page.getByRole('radio', { name: 'Week' })).toBeChecked();
  });

  test('toast offers undo', async ({ page }) => {
    await page.getByRole('button', { name: 'Show toast' }).click();
    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(page.locator('.u-toast')).toHaveText(/Note brought back/);
  });
});

test('paper shows this week first, with older weeks closed', async ({ page }) => {
  await seedDemo(page);
  await page.goto(`${DEV}/app/papers`);
  const weeks = page.getByRole('main').getByRole('heading', { level: 2 });
  await expect(weeks).toHaveText([/Week 6.*Now/, /Week 5/, /Week 4/, /Any week/]);
  await expect(page.getByRole('link', { name: 'Lecture 11: Recursion' })).toBeVisible();
  const old = page.getByRole('link', { name: 'Lecture 8: Functions' });
  await expect(old).toBeHidden();
  await page.getByRole('button', { name: /Week 4/ }).click();
  await old.click();
  await expect(page.getByRole('heading', { name: 'This file is not on this device' })).toBeVisible();
  await page.getByRole('button', { name: 'Back to COMPX101' }).click();
  await expect(weeks.first()).toBeVisible();
});

test('finds things from the keyboard', async ({ page }) => {
  await seedDemo(page);
  await page.keyboard.press('Control+k');
  await page.keyboard.type('norm dist');
  const box = page.getByRole('combobox', { name: /find/ }).filter({ visible: true });
  await expect(box).toBeFocused();
  await expect(page.getByRole('option', { name: /The normal distribution/ })).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { level: 1, name: 'The normal distribution' })).toBeVisible();
});

test('dropping a file does not replace the app, and asks where it goes', async ({ page }) => {
  await seedDemo(page);
  const data = await page.evaluateHandle(() => {
    const transfer = new DataTransfer();
    transfer.items.add(new File(['x'], 'notes.pdf'));
    return transfer;
  });
  await page.dispatchEvent('main', 'dragover', { dataTransfer: data });
  await expect(page.getByText('Drop to add')).toBeVisible();
  await page.dispatchEvent('main', 'drop', { dataTransfer: data });
  await expect(page.getByRole('heading', { name: 'Where does this file go?' })).toBeVisible();
});

test('papers move by dragging them along the row', async ({ page }) => {
  test.skip(isPhone(page), 'Phones use the arrows on the All papers page');
  await seedDemo(page);
  const row = page.getByRole('navigation', { name: 'Papers' }).getByRole('link');
  await row.nth(2).dragTo(row.nth(0));
  await expect(row).toHaveText(['MATHS101', 'COMPX101', 'STATS111', 'PHILO102']);
});
