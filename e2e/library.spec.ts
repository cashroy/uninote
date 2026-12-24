import type { Database } from '@uninote/core';
import { DEV, expect, expectAccessible, expectNoSideScroll, firstRun, isPhone, test } from './helpers';
import type { Page } from '@playwright/test';
import { codePy, hostileDocx, hostileHtml, hostilePdf, hostileSvg, labDocx, lecturePdf, longPdf, readingMd, type Sample, scannedPdf, sheetXlsx, slidesPptx, unknownFile, whiteboardPng } from './samples';

// Each reads real files in workers, which Safari's engine on Windows is slow at.
test.describe.configure({ timeout: 45_000 });

const tray = (page: Page) => page.getByRole('region', { name: 'Files being added' });

/** The way a phone and a computer both have: the picker behind Add files or the + menu. */
async function add(page: Page, ...files: Sample[]) {
  if (isPhone(page)) {
    await page.getByRole('button', { name: 'Add', exact: true }).click();
    await page.getByRole('dialog').getByRole('button', { name: /^File/ }).click();
  }
  const picking = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: isPhone(page) ? 'Choose files or photos' : 'Add files' }).click();
  await (await picking).setFiles(files);
  await expect(tray(page).getByRole('status')).toHaveText(files.length === 1 ? 'Added 1 file' : `Added ${files.length} files`);
}
const closeTray = (page: Page) => tray(page).getByRole('button', { name: 'Close' }).click();
const main = (page: Page) => page.getByRole('main');
const open = async (page: Page, title: string) => {
  await main(page).getByRole('link', { name: title }).first().click();
  await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();
};
async function files(page: Page) {
  await page.getByRole('link', { name: 'Files', exact: true }).click();
  await expect(page.getByLabel('Sort')).toBeVisible();
}

/** Files dropped on the window, as from a folder on the desktop. */
async function drop(page: Page, list: Sample[]) {
  await page.evaluate((all) => {
    const data = new DataTransfer();
    for (const f of all) data.items.add(new File([Uint8Array.from(atob(f.bytes), (c) => c.charCodeAt(0))], f.name, { type: f.type }));
    window.dispatchEvent(new DragEvent('drop', { dataTransfer: data, bubbles: true, cancelable: true }));
  }, list.map((f) => ({ name: f.name, type: f.mimeType, bytes: f.buffer.toString('base64') })));
}

test('files are added with a guess, can be changed on the spot, and taken back', async ({ page }) => {
  await firstRun(page, ['COMPX203', 'PSYCH101'], '4');
  await add(page, lecturePdf(), labDocx(), whiteboardPng());
  await expect(tray(page).getByLabel('Type of Week 5 Lecture - Graph algorithms')).toHaveValue('slides');
  await expect(tray(page).getByLabel('Week of Week 5 Lecture - Graph algorithms')).toHaveValue('5');
  await expect(tray(page).getByLabel('Type of Lab 3 - Linked lists')).toHaveValue('lab');
  await expect(tray(page).getByLabel('Week of Whiteboard')).toHaveValue('4');
  await tray(page).getByLabel('Week of Whiteboard').selectOption('2');
  await expect(main(page).getByRole('heading', { name: 'Week 2' })).toBeVisible();
  await expectAccessible(page);

  await tray(page).getByRole('button', { name: 'Undo' }).click();
  await expect(main(page).getByRole('link', { name: 'Lab 3 - Linked lists' })).toBeHidden();
  await page.getByRole('button', { name: 'Keep them' }).click();
  await expect(main(page).getByRole('link', { name: 'Lab 3 - Linked lists' })).toBeVisible();
  // The same file again is not a second copy.
  if (!isPhone(page)) {
    await page.locator('input[aria-label="Files to add"]').first().setInputFiles(labDocx());
    await expect(tray(page)).toContainText('Already here as Lab 3 - Linked lists');
  }
});

test('dropping with no paper open asks which, and an unknown or empty file is explained', async ({ page }) => {
  await firstRun(page, ['COMPX203', 'PSYCH101']);
  await page.goto('/app/');
  await expect(page.getByRole('heading', { level: 1, name: 'Today' })).toBeVisible();
  await drop(page, [unknownFile(), { name: 'nothing.pdf', mimeType: 'application/pdf', buffer: Buffer.alloc(0) }]);
  await page.getByRole('dialog', { name: 'Where do these 2 files go?' }).getByRole('button', { name: 'PSYCH101' }).click();
  await expect(tray(page)).toContainText('Kept as it is. UniNote cannot show or search this type.');
  await expect(tray(page)).toContainText('It is empty, so there is nothing to add.');
  await tray(page).getByRole('link', { name: 'Simulation.blend' }).click();
  await expect(page.getByRole('heading', { name: 'Download this file to open it' })).toBeVisible();
  const saving = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download' }).click();
  expect((await saving).suggestedFilename()).toBe('Simulation.blend');
});

test('items are renamed, moved, selected, deleted and restored', async ({ page }) => {
  await firstRun(page, ['COMPX203', 'PSYCH101'], '4');
  await add(page, lecturePdf(), labDocx(), codePy());
  await closeTray(page);
  await files(page);
  await page.getByRole('button', { name: 'More for queue_demo.py' }).click();
  await page.getByRole('menuitem', { name: 'Rename' }).click();
  await page.getByRole('textbox', { name: /name/i }).last().fill('Queue demo');
  await page.keyboard.press('Enter');
  await expect(main(page).getByRole('link', { name: 'Queue demo' })).toBeVisible();

  await page.getByLabel('Sort').selectOption('week');
  await page.getByRole('button', { name: 'More for Queue demo' }).click();
  await page.getByRole('menuitem', { name: 'Move or change type' }).click();
  await page.getByRole('dialog').getByLabel('Week').selectOption('9');
  await page.getByRole('dialog').getByRole('button', { name: 'Move' }).click();
  await expect(main(page).getByRole('heading', { name: 'Week 9' })).toBeVisible();
  await page.getByRole('button', { name: 'Undo' }).last().click();
  await expect(main(page).getByRole('heading', { name: 'Week 9' })).toBeHidden();

  await page.getByRole('button', { name: 'More for Queue demo' }).click();
  await page.getByRole('menuitem', { name: 'Select' }).click();
  await main(page).getByRole('checkbox', { name: 'Select Lab 3 - Linked lists' }).check();
  await expect(page.getByRole('toolbar', { name: 'Selected items' })).toContainText('2 selected');
  await expectAccessible(page);
  await page.getByRole('toolbar', { name: 'Selected items' }).getByRole('button', { name: 'Delete' }).click();
  await expect(main(page).getByRole('link', { name: 'Queue demo' })).toBeHidden();

  await main(page).getByRole('link', { name: 'Recently deleted' }).click();
  await page.getByRole('button', { name: 'Restore Queue demo' }).click();
  await expect(page.getByRole('button', { name: 'Restore Queue demo' })).toBeHidden();
  await page.getByRole('button', { name: 'Empty' }).click();
  await page.getByRole('button', { name: 'Delete for good' }).click();
  await expect(page.getByRole('heading', { name: 'Nothing here' })).toBeVisible();
  await page.goBack();
  await expect(main(page).getByRole('link', { name: 'Queue demo' })).toBeVisible();
  await expect(main(page).getByRole('link', { name: 'Lab 3 - Linked lists' })).toBeHidden();
});

test('an item can be dragged to another week, type and paper', async ({ page }) => {
  test.skip(isPhone(page), 'Phones use the menu.');
  await firstRun(page, ['COMPX203', 'PSYCH101'], '4');
  await add(page, codePy());
  await closeTray(page);
  await files(page);
  const drag = async (to: () => ReturnType<Page['locator']>) => {
    const from = (await main(page).getByRole('link', { name: 'queue_demo.py' }).boundingBox())!;
    await page.mouse.move(from.x + 20, from.y + 8);
    await page.mouse.down();
    await page.mouse.move(from.x + 40, from.y + 20, { steps: 4 });
    const box = (await to().boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 6 });
    await page.mouse.up();
  };
  await drag(() => main(page).getByText('Week 7', { exact: true }).last());
  await expect(main(page).getByRole('listitem').filter({ hasText: 'queue_demo.py' })).toContainText('Week 7');
  await drag(() => main(page).getByText('Lab', { exact: true }).last());
  await expect(main(page).getByRole('heading', { name: 'Lab' })).toBeVisible();
  await drag(() => page.getByRole('navigation', { name: 'Papers' }).getByRole('link', { name: 'PSYCH101' }));
  await expect(page.getByText('1 item moved to PSYCH101', { exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'No files yet' })).toBeVisible();
});

test('a PDF opens, turns pages, finds words, zooms, and remembers its page', async ({ page }) => {
  await firstRun(page, ['COMPX203']);
  await add(page, longPdf(30));
  await closeTray(page);
  await open(page, 'Course reader');
  await expect(page.locator('.textLayer').first()).toContainText('Chapter 1');
  await expectAccessible(page);
  const at = page.getByRole('textbox', { name: 'Page, of 30' });
  await page.getByRole('button', { name: 'Next page' }).click();
  await expect(at).toHaveValue('2');
  await at.fill('12');
  await at.press('Enter');
  await expect(page.getByText('This is page 12 of the reader.')).toBeVisible();
  await page.getByRole('button', { name: 'Larger' }).click();
  await expect(page.getByRole('button', { name: /^Size 120%/ })).toBeVisible();
  await page.getByRole('button', { name: /^Size 120%/ }).click();
  await expect(page.getByRole('button', { name: /^Size 100%/ })).toBeVisible();
  await expect(at).toHaveValue('12');

  await page.getByRole('button', { name: 'Find' }).click();
  await page.getByRole('searchbox', { name: 'Find in this document' }).or(page.getByLabel('Find in this document')).first().fill('zeugma');
  await expect(page.getByText('1 of 1')).toBeVisible();
  await expect(at).toHaveValue('29');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(600);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('heading', { level: 1, name: 'COMPX203' })).toBeVisible();
  await open(page, 'Course reader');
  await expect(at).toHaveValue('29');
});

test('Word, PowerPoint, Excel, pictures, code and Markdown are all shown', async ({ page }) => {
  test.slow();
  await firstRun(page, ['COMPX203']);
  await add(page, labDocx(), slidesPptx(), sheetXlsx(), whiteboardPng(), codePy(), readingMd());
  await closeTray(page);
  const doc = page.getByRole('region', { name: 'Document' });
  const back = () => page.getByRole('button', { name: 'Back to COMPX203' }).click();
  await open(page, 'Lab 3 - Linked lists');
  await expect(doc.getByRole('heading', { name: 'Before you start' })).toBeVisible();
  await expect(doc.getByRole('cell', { name: 'Remove by value' })).toBeVisible();
  await expect(doc.locator('.katex').first()).toBeVisible();
  await expectAccessible(page);
  await back();
  await open(page, 'Lecture 6 Memory and learning');
  await expect(doc.getByText('Working memory')).toBeAttached();
  await page.getByRole('button', { name: 'Next slide' }).click();
  await expect(page.getByRole('textbox', { name: 'Slide, of 3' })).toHaveValue('2');
  await expectAccessible(page);
  await back();
  await open(page, 'Tutorial 2 enzyme data');
  await expect(doc.getByRole('cell', { name: '27.5' })).toBeVisible();
  await expectNoSideScroll(page);
  await back();
  await open(page, 'Whiteboard');
  await expect(doc.getByRole('img', { name: 'Whiteboard' })).toBeVisible();
  await back();
  await open(page, 'queue_demo.py');
  await expect(doc.locator('.hljs-keyword').first()).toHaveText('from');
  await back();
  await open(page, 'Reading guide');
  await expect(doc.getByRole('cell', { name: 'Admissible' })).toBeVisible();
});

test('hostile files run nothing and fetch nothing', async ({ page }) => {
  test.slow();
  const outside: string[] = [];
  page.on('request', (r) => {
    const { protocol, hostname } = new URL(r.url());
    if (protocol.startsWith('http') && hostname !== 'localhost') outside.push(r.url());
  });
  page.on('dialog', (d) => outside.push(`dialog ${d.message()}`));
  await firstRun(page, ['COMPX203']);
  await add(page, hostilePdf(), hostileDocx(), hostileHtml(), hostileSvg(), readingMd());
  await closeTray(page);
  for (const [title, sign] of [['Free answers', '.textLayer span'], ['Essay template', 'text=Press here'], ['page.html', 'text=window.__hacked'], ['Diagram', 'img[alt=Diagram]'], ['Reading guide', 'text=not loaded']] as const) {
    await open(page, title);
    await expect(page.locator(sign).first()).toBeVisible();
    if (title === 'Free answers') await page.locator('.pdfViewer .page').first().click({ position: { x: 100, y: 80 } });
    if (title === 'Essay template') await page.getByText('Press here').click();
    await page.waitForTimeout(200);
    await page.getByRole('button', { name: 'Back to COMPX203' }).click();
  }
  expect(await page.evaluate(() => (window as unknown as { __hacked?: number }).__hacked)).toBeUndefined();
  expect(outside).toEqual([]);
});

test('search finds words inside files, forgives typing, and opens the right page', async ({ page }) => {
  await firstRun(page, ['COMPX203', 'PSYCH101']);
  await add(page, longPdf(30), slidesPptx(), scannedPdf());
  await closeTray(page);
  const search = async (text: string) => {
    if (isPhone(page)) await page.getByRole('button', { name: 'Search' }).click();
    const box = page.getByRole('combobox', { name: 'Ask, find or drop a file' }).last();
    await box.fill(text);
  };
  // Reading the files takes a moment after they are added.
  await expect(async () => {
    await page.keyboard.press('Escape');
    await search('zeugma');
    await expect(page.getByRole('listbox', { name: 'Results' }).getByRole('option')).toHaveText([/zeugma/, /^Ask/], { timeout: 1000 });
  }).toPass();
  await expect(page.getByRole('listbox', { name: 'Results' }).getByRole('option').first()).toContainText('page 29');
  await expect(page.getByRole('listbox', { name: 'Results' }).getByRole('option').locator('mark')).toHaveText('zeugma');
  await page.keyboard.press('Enter');
  await expect(page.locator('.textLayer .highlight').first()).toHaveText('zeugma');
  await expect(page.getByRole('textbox', { name: 'Page, of 30' })).toHaveValue('29');
  await page.getByRole('button', { name: 'Back to COMPX203' }).click();
  await search('hipocampus sleep');
  await expect(page.getByRole('listbox', { name: 'Results' }).getByRole('option').first()).toContainText('slide 3');
  await page.keyboard.press('Escape');
  if (isPhone(page)) await page.keyboard.press('Escape');
  await open(page, 'Scanned handout');
  await expect(page.getByText('Scanned, no words to search')).toBeAttached();
});

test('a picture can be pasted, and a full device says so', async ({ page }) => {
  await firstRun(page, ['COMPX203']);
  const paste = (name: string, bytes: string) =>
    page.evaluate(([n, b]) => {
      const data = new DataTransfer();
      data.items.add(new File([Uint8Array.from(atob(b!), (c) => c.charCodeAt(0))], n!, { type: 'image/png' }));
      const event = new Event('paste', { bubbles: true, cancelable: true });
      Object.defineProperty(event, 'clipboardData', { value: data });
      document.body.dispatchEvent(event);
    }, [name, bytes]);
  await paste('image.png', whiteboardPng().buffer.toString('base64'));
  await expect(tray(page).getByRole('link', { name: /^Pasted picture/ })).toBeVisible();
  await closeTray(page);
  await page.evaluate(() => (navigator.storage.estimate = async () => ({ quota: 1000, usage: 995 })));
  await paste('second.png', codePy().buffer.toString('base64'));
  await expect(tray(page)).toContainText('There is not enough space on this device.');
});

test('reading a long PDF carries on after a reload', async ({ page }) => {
  // How far it got is only visible in the database, which development hands out.
  await page.goto(`${DEV}/app/`);
  await page.getByRole('textbox', { name: 'Paper 1' }).fill('COMPX203');
  await page.getByRole('button', { name: /^Start with/ }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'COMPX203' })).toBeVisible();
  await page.locator('input[aria-label="Files to add"]').first().setInputFiles(longPdf(1500));
  const progress = () =>
    page.evaluate(async () => {
      const { db } = (window as unknown as { uninoteDev: { db: Database } }).uninoteDev;
      const [file] = await db.files.list();
      return (file && (await db.local.get<{ state: string; done: number; total: number }>('text', file.id))) ?? { state: 'none', done: 0, total: 0 };
    });
  await expect.poll(async () => (await progress()).done, { intervals: [10] }).toBeGreaterThan(0);
  await page.reload();
  await expect(page.getByRole('heading', { level: 1, name: 'COMPX203' })).toBeVisible();
  const half = await progress();
  expect(half.done).toBeGreaterThan(0);
  expect(half.done).toBeLessThan(1500);
  await expect.poll(async () => (await progress()).state, { timeout: 30_000 }).toBe('done');
  expect(await progress()).toMatchObject({ done: 1500, total: 1500 });
});
