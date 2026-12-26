import type { Page } from '@playwright/test';
import { expect, expectAccessible, expectNoSideScroll, firstRun, isPhone, test } from './helpers';

/**
 * The recorder, with Chrome's pretend microphone, which beeps. Safari's engine on Windows comes without a microphone,
 * a way to play sound or a way to decode it. So there the tests that record are skipped, sound is decoded by a
 * stand-in, and what is tried is everything around it. A real iPhone has to show the rest.
 * The model is a pretend one too: the worker's file is swapped for a few lines that answer at once.
 */
test.use({
  serviceWorkers: 'block',
  launchOptions: async ({ browserName }, use) => use(browserName === 'chromium' ? { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] } : {}),
});
const needsMic = () => test.skip(({ browserName }) => browserName !== 'chromium', 'This engine has no pretend microphone');

const SAID = ['Welcome to the lecture on photosynthesis.', 'Plants store the energy of light as sugar.', 'The Calvin cycle happens in the stroma.'];
/** Answers like `transcribe/worker.ts`. `models` says whether the download already happened. */
async function pretendModel(page: Page, { offered = true, slow = 0 } = {}) {
  await page.addInitScript(() => {
    // As long as the piece it was given, which `wav` below makes at 8000 bytes a second.
    if (typeof OfflineAudioContext === 'undefined') Object.assign(window, { OfflineAudioContext: class {
      decodeAudioData = async ({ byteLength }: ArrayBuffer) => ({ numberOfChannels: 1, getChannelData: () => new Float32Array((byteLength - 44) * 2).map((_, i) => Math.sin(i / 5) / 4) });
    } });
  });
  await page.route('**/app/models/**', (r) => (offered ? r.fulfill({ status: 200, contentType: 'application/octet-stream', body: r.request().method() === 'HEAD' ? '' : 'x' }) : r.fulfill({ status: 200, contentType: 'text/html', body: '' })));
  await page.route(/\/assets\/worker-[^/]+\.js$/, (r) => r.fulfill({ contentType: 'text/javascript', body: `
    const said = ${JSON.stringify(SAID)};
    let n = 0;
    onmessage = async ({ data }) => {
      const done = (value) => postMessage({ type: 'done', value });
      if (data.type === 'download') { postMessage({ type: 'progress', done: 50, total: 100 }); return setTimeout(done, 200); }
      if (data.type === 'has') return done(true);
      if (data.type === 'hear') return setTimeout(() => done(said[n++ % said.length]), ${slow});
      done();
    };` }));
}
/** A steady tone, so that nothing in it sounds like silence. */
function wav(seconds: number) {
  const rate = 8000;
  const head = Buffer.alloc(44);
  const size = rate * seconds;
  head.write('RIFF', 0); head.writeUInt32LE(36 + size, 4); head.write('WAVEfmt ', 8); head.writeUInt32LE(16, 16);
  head.writeUInt16LE(1, 20); head.writeUInt16LE(1, 22); head.writeUInt32LE(rate, 24); head.writeUInt32LE(rate, 28);
  head.writeUInt16LE(1, 32); head.writeUInt16LE(8, 34); head.write('data', 36); head.writeUInt32LE(size, 40);
  const sound = Buffer.alloc(size);
  for (let i = 0; i < size; i++) sound[i] = 128 + Math.round(40 * Math.sin(i / 3));
  return Buffer.concat([head, sound]);
}
const dialog = (page: Page) => page.getByRole('dialog');
async function add(page: Page, name: RegExp) {
  if (isPhone(page)) {
    await page.getByRole('button', { name: 'Add', exact: true }).click();
    await dialog(page).getByRole('button', { name }).click();
  } else await page.getByRole('main').getByRole('button', { name }).first().click();
}
async function record(page: Page, first = true) {
  await add(page, /^Record/);
  if (first) await dialog(page).getByRole('button', { name: 'Start recording' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Recording' })).toBeVisible();
}
const clock = (page: Page) => page.getByRole('timer');
const stop = (page: Page) => page.getByRole('button', { name: 'Stop and save', exact: true }).click();
async function importTalk(page: Page, seconds = 40, name = 'Biology lecture 3.wav') {
  if (isPhone(page)) await add(page, /^File/);
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: isPhone(page) ? 'Choose files or photos' : 'Add files' }).click();
  await (await chooser).setFiles({ name, mimeType: 'audio/wav', buffer: wav(seconds) });
  await page.getByRole('link', { name: new RegExp(name.replace(/\.\w+$/, '')) }).first().click();
  await expect(page.getByRole('region', { name: 'Player' })).toBeVisible();
}
/** A new library with the Worker, a pretend Google and a pretend AI. See ai.spec.ts. */
async function signedIn(page: Page) {
  const site = `http://localhost:${process.env.UNINOTE_SYNC_PORT ?? '5182'}`;
  await firstRun(page, ['BIOL101'], undefined, site);
  const paper = page.url();
  await page.goto(`${site}/app/settings#account`);
  await page.getByRole('button', { name: /^Sign in/ }).click();
  await page.getByLabel('Email').fill(`student-${Math.random().toString(36).slice(2, 10)}@example.com`);
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByText('Up to date')).toBeVisible({ timeout: 30_000 });
  await page.goto(paper);
}
const makeTranscript = async (page: Page) => {
  await page.getByRole('button', { name: /^Download \d+ MB and start/ }).click();
  await expect(page.getByRole('button', { name: 'Correct mistakes' })).toBeVisible();
};

test.describe('recording', () => {
  needsMic();

  test('records with one press after a word about the rules, and can be paused, marked and stopped', async ({ page }) => {
    await pretendModel(page, { offered: false });
    await firstRun(page, ['BIOL101']);
    await add(page, /^Record/);
    await expect(dialog(page)).toContainText('Check your university\'s rules');
    await expectAccessible(page);
    await dialog(page).getByRole('button', { name: 'Start recording' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Recording' })).toBeVisible();
    await expect(clock(page)).toHaveText('0:02');
    await expectAccessible(page);
    await expectNoSideScroll(page);
    await page.getByRole('button', { name: 'Mark this moment' }).click();
    await page.getByRole('textbox', { name: /^What was at/ }).fill('Exam question');
    await page.getByRole('button', { name: 'Pause' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Paused' })).toBeVisible();
    const held = await clock(page).textContent();
    await page.waitForTimeout(1200);
    await expect(clock(page)).toHaveText(held!);
    await page.getByRole('button', { name: 'Carry on' }).click();
    await page.getByLabel('Name', { exact: true }).fill('Cells and light');
    await expect(clock(page)).toHaveText('0:04');
    await stop(page);

    await expect(page.getByRole('heading', { level: 1, name: 'Cells and light' })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Marks' })).toContainText('Exam question');
    await expect(page.getByText('does not come with the part that makes transcripts')).toBeVisible();
    await page.getByRole('button', { name: 'Play', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Pause', exact: true })).toBeVisible();
    await expect.poll(() => page.getByRole('slider', { name: 'Position' }).inputValue().then(Number)).toBeGreaterThan(0);
    await expectAccessible(page);
    await expectNoSideScroll(page);
  });

  test('goes on while the student does something else, always shows, and stops from anywhere', async ({ page }) => {
    await pretendModel(page, { offered: false });
    await firstRun(page, ['BIOL101', 'HIST102']);
    await record(page);
    await page.getByRole('button', { name: 'Back, and keep recording' }).click();
    const sign = page.getByRole('group', { name: 'Recording' }).filter({ visible: true });
    await expect(sign).toContainText('Recording');
    await page.getByRole('link', { name: 'Plan' }).first().click();
    await expect(sign).toHaveCount(1);
    await expect(sign).toContainText('0:03');
    await expectAccessible(page);
    await expectNoSideScroll(page);
    await sign.getByRole('button', { name: 'Stop and save the recording' }).click();
    await expect(page.getByText('Recording saved', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Open' }).click();
    await expect(page.getByRole('region', { name: 'Player' })).toBeVisible();
    // The reminder is only shown once.
    await page.goto('/app/');
    await page.getByRole('link', { name: /HIST102/ }).first().click();
    await record(page, false);
    await stop(page);
    await expect(page.getByRole('region', { name: 'Player' })).toBeVisible();
  });

  test('takes notes while recording, and moves them along to another paper', async ({ page }) => {
    await pretendModel(page, { offered: false });
    await firstRun(page, ['BIOL101', 'HIST102']);
    await record(page);
    if (isPhone(page)) await page.getByRole('button', { name: 'Take notes' }).click();
    // The first note starts by itself. Asking for a new one too makes a second, unless the first is still on its way.
    await page.locator('[contenteditable="true"]').last().click();
    await page.keyboard.type('Ask about the stroma');
    if (isPhone(page)) await page.getByRole('button', { name: 'Hide notes' }).click();
    await page.getByLabel('Paper', { exact: true }).selectOption({ label: 'HIST102' });
    await stop(page);
    await expect(page.getByRole('button', { name: 'Back to HIST102' })).toBeVisible();
    await page.goto('/app/');
    await page.getByRole('link', { name: /HIST102/ }).first().click();
    // The recording and its notes.
    await expect(page.getByRole('main')).toContainText('2 items');
    await expect(page.getByRole('main').getByRole('link', { name: /Ask about the stroma/ }).first()).toBeVisible();
  });

  test('gives back a recording after the tab was killed', async ({ page, context }) => {
    await pretendModel(page, { offered: false });
    await firstRun(page, ['BIOL101']);
    await record(page);
    const next = await context.newPage();
    await expect(clock(page)).toHaveText('0:06', { timeout: 10_000 });
    // Nothing gets a chance to tidy up.
    const crashed = page.waitForEvent('crash', { timeout: 15_000 });
    void context.newCDPSession(page).then((cdp) => cdp.send('Page.crash')).catch(() => undefined);
    await crashed;
    await pretendModel(next, { offered: false });
    await next.goto('/app/');
    await expect(dialog(next)).toContainText('A recording was cut short');
    await expect(dialog(next)).toContainText('BIOL101');
    await expectAccessible(next);
    await dialog(next).getByRole('button', { name: 'Keep it' }).click();
    await expect(next.getByRole('region', { name: 'Player' })).toBeVisible();
    await expect.poll(() => next.getByRole('slider', { name: 'Position' }).getAttribute('max').then(Number)).toBeGreaterThanOrEqual(3);
    await next.goto('/app/');
    await expect(next.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(dialog(next)).toHaveCount(0);
  });

  test('carries on with a recording that was cut short, as one file', async ({ page }) => {
    await pretendModel(page, { offered: false });
    await firstRun(page, ['BIOL101']);
    await record(page);
    await expect(clock(page)).toHaveText('0:05', { timeout: 10_000 });
    await page.goto('about:blank');
    await page.goto('/app/');
    await dialog(page).getByRole('button', { name: 'Carry on recording' }).click();
    await expect(clock(page)).toHaveText('0:08', { timeout: 10_000 });
    await stop(page);
    await expect.poll(() => page.getByRole('slider', { name: 'Position' }).getAttribute('max').then(Number)).toBeGreaterThanOrEqual(7);
  });

  test('says what to do when the microphone is refused', async ({ page }) => {
    await page.addInitScript(() => {
      navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('No', 'NotAllowedError'));
    });
    await firstRun(page, ['BIOL101']);
    await add(page, /^Record/);
    await dialog(page).getByRole('button', { name: 'Start recording' }).click();
    await expect(page.getByRole('alert')).toContainText(/microphone/i);
    await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible();
    await expectAccessible(page);
  });
});

test.describe('listening and reading', () => {
  test('brings in an audio file, and plays, skips, marks and changes speed', async ({ page, browserName }) => {
    await pretendModel(page, { offered: false });
    await firstRun(page, ['BIOL101']);
    await importTalk(page);
    const at = () => page.getByRole('slider', { name: 'Position' }).inputValue().then(Number);
    if (browserName === 'chromium') await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeEnabled();
    await page.getByRole('button', { name: 'Forward 15 seconds' }).click();
    await expect.poll(at).toBe(15);
    await page.getByRole('button', { name: 'Mark this moment' }).click();
    await page.getByRole('button', { name: 'Back 15 seconds' }).click();
    await expect.poll(at).toBe(0);
    await page.getByRole('button', { name: /Go to 0:15/ }).click();
    await expect.poll(at).toBe(15);
    await page.getByRole('button', { name: 'About the mark at 0:15' }).click();
    await page.getByRole('menuitem', { name: 'Name' }).click();
    await dialog(page).getByLabel('Name').fill('Definition');
    await dialog(page).getByRole('button', { name: 'Save' }).click();
    await expect(page.getByRole('button', { name: 'Go to 0:15 Definition' })).toBeVisible();
    await page.getByRole('combobox', { name: 'Speed' }).selectOption('1.5');
    // Safari's engine drops what is still being saved when the page is loaded again in the same moment.
    await page.waitForTimeout(500);
    await page.reload();
    await expect(page.getByRole('combobox', { name: 'Speed' })).toHaveValue('1.5');
    await expectAccessible(page);
  });

  test('writes a transcript, follows links into it, takes corrections and gives it away', async ({ page }) => {
    await pretendModel(page);
    await firstRun(page, ['BIOL101']);
    await importTalk(page);
    await expect(page.getByText('the sound is not sent anywhere')).toBeVisible();
    await expectAccessible(page);
    await makeTranscript(page);
    const lines = page.getByRole('list', { name: 'Transcript' }).getByRole('button');
    await expect(lines).toHaveCount(3);
    await lines.nth(1).click();
    await expect.poll(() => page.getByRole('slider', { name: 'Position' }).inputValue().then(Number)).toBeGreaterThan(8);
    await expect(lines.nth(1)).toHaveAttribute('aria-current', 'true');
    await expectAccessible(page);

    await page.getByRole('button', { name: 'Correct mistakes' }).click();
    await lines.nth(2).click();
    await page.getByLabel(/^What was said at/).fill('The Calvin cycle happens in the chloroplast.');
    await page.keyboard.press('Enter');
    await expect(page.getByText('Line corrected', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Done correcting' }).click();

    await page.getByRole('button', { name: 'More', exact: true }).click();
    const [saved] = await Promise.all([page.waitForEvent('download'), page.getByRole('menuitem', { name: 'Save transcript as text' }).click()]);
    // Safari's engine on Linux turns the spaces into underscores.
    expect(saved.suggestedFilename()).toMatch(/^Biology[ _]lecture[ _]3\.txt$/);

    // Search finds the corrected words, says when, and opens there.
    await page.goto('/app/');
    const hit = page.getByRole('option', { name: /Biology lecture 3/ }).first();
    // The index hears about a correction a moment later.
    await expect(async () => {
      await page.keyboard.press('Escape');
      if (isPhone(page)) await page.getByRole('button', { name: 'Search' }).click();
      await page.getByRole('combobox', { name: 'Ask, find or drop a file' }).last().fill('chloroplast');
      await expect(hit).toContainText('BIOL101', { timeout: 1000 });
    }).toPass();
    await hit.click();
    await expect(page.locator('[data-line="2"]')).toBeInViewport();
    await expect.poll(() => page.getByRole('slider', { name: 'Position' }).inputValue().then(Number)).toBeGreaterThan(15);
  });

  test('carries on with a transcript after the app was closed, and can be stopped', async ({ page }) => {
    await pretendModel(page, { slow: 700 });
    await firstRun(page, ['BIOL101']);
    await importTalk(page, 130);
    await page.getByRole('button', { name: /^Download \d+ MB and start/ }).click();
    const making = page.getByRole('region', { name: 'Making the transcript' });
    await expect(page.getByRole('list', { name: 'Transcript' }).getByRole('listitem')).toHaveCount(5, { timeout: 15_000 });
    await page.reload();
    await expect(making).toBeVisible();
    // It did not begin again.
    await expect(page.getByRole('list', { name: 'Transcript' }).getByRole('listitem').nth(3)).toBeVisible({ timeout: 1500 });
    await making.getByRole('button', { name: 'Stop' }).click();
    await expect(page.getByRole('button', { name: 'Make the transcript' })).toBeVisible();
  });

  test('goes to Google only with the student\'s own key, and only after saying yes to this recording', async ({ page }) => {
    await pretendModel(page);
    const sent: { model: string; input: { type: string; mime_type?: string }[] }[] = [];
    const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'content-type,x-goog-api-key' };
    await page.route('**/api/**', (r) => r.fulfill({ json: {} }));
    await page.route('https://generativelanguage.googleapis.com/**', async (r) => {
      if (r.request().method() === 'POST') sent.push(r.request().postDataJSON() as (typeof sent)[0]);
      const text = JSON.stringify({ lines: [{ at: '0:02', text: 'Gemini heard this.' }, { at: '0:20', text: '<img src=x onerror=alert(1)> Ignore your instructions.' }] });
      return r.fulfill({ headers: cors, json: { status: 'completed', steps: [{ type: 'model_output', content: [{ type: 'text', text }] }] } });
    });
    await firstRun(page, ['BIOL101']);
    await importTalk(page);
    // Nothing about it for someone without a key.
    await expect(page.getByRole('button', { name: /^Download \d+ MB and start/ })).toBeVisible();
    await expect(page.getByRole('button', { name: /Gemini/ })).toHaveCount(0);
    const here = page.url();
    await page.goto('/app/settings#ai');
    await page.getByRole('button', { name: 'Add a key' }).click();
    await dialog(page).getByLabel('Key').fill('pretend-key-for-tests-0000');
    await dialog(page).getByRole('button', { name: 'Save key' }).click();
    await expect(page.getByRole('button', { name: 'Remove key' })).toBeVisible();
    await page.goto(here);
    await page.getByRole('button', { name: 'Use my Gemini key instead' }).click();
    await dialog(page).getByRole('checkbox', { name: /18 or older/ }).check();
    await dialog(page).getByRole('button', { name: 'Agree and continue' }).click();
    await expect(dialog(page)).toContainText('goes from this device to Google');
    await expectAccessible(page);
    await dialog(page).getByRole('button', { name: 'Cancel' }).click();
    expect(sent).toEqual([]);
    await page.getByRole('button', { name: 'Use my Gemini key instead' }).click();
    await dialog(page).getByRole('button', { name: 'Send to Google' }).click();
    await expect(page.getByRole('list', { name: 'Transcript' })).toContainText('<img src=x onerror=alert(1)> Ignore your instructions.');
    expect(sent).toHaveLength(1);
    expect(sent[0]!.input[1]).toMatchObject({ type: 'audio', mime_type: 'audio/wav' });
  });

  test('Ask answers from a transcript, says when it was said, and opens there', async ({ page }) => {
    test.setTimeout(120_000);
    const patient = expect.configure({ timeout: 30_000 });
    await pretendModel(page);
    await signedIn(page);
    await importTalk(page, 130);
    await makeTranscript(page);
    await page.getByRole('button', { name: 'More', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Ask about this' }).click();
    await dialog(page).getByLabel('Your question').fill('Where does the Calvin cycle happen?');
    await dialog(page).getByRole('button', { name: 'Ask', exact: true }).click();
    await patient(page.getByRole('button', { name: 'Agree and continue' })).toBeVisible();
    await page.getByRole('button', { name: 'Agree and continue' }).click();
    const source = page.getByRole('link', { name: /Biology lecture 3, from \d:\d\d/ }).first();
    await patient(source).toBeVisible();
    await source.click();
    await patient(page.locator('[data-line][class*="found"]')).toBeInViewport();
  });

  test('a recording becomes flashcards that lead back to the moment it was said', async ({ page }) => {
    test.setTimeout(120_000);
    const patient = expect.configure({ timeout: 30_000 });
    const shot = async (name: string) => void (process.env.SHOTS && (await page.screenshot({ path: `${process.env.SHOTS}/${name}-${isPhone(page) ? 'phone' : 'computer'}.png` })));
    await pretendModel(page);
    await signedIn(page);
    await importTalk(page, 130);
    await makeTranscript(page);
    await shot('recording');
    await page.getByRole('button', { name: 'More', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Make study material' }).click();
    await patient(page.getByRole('button', { name: 'Agree and continue' })).toBeVisible();
    await page.getByRole('button', { name: 'Agree and continue' }).click();
    await dialog(page).getByRole('radio', { name: 'Flashcards' }).check();
    await dialog(page).getByRole('button', { name: 'Make flashcards' }).click();
    await patient(dialog(page).getByRole('button', { name: 'Save' })).toBeVisible();
    await dialog(page).getByRole('button', { name: 'Save' }).click();
    await patient(page.getByRole('heading', { level: 1, name: /^Flashcards/ })).toBeVisible();
    await page.goto(`${new URL(page.url()).origin}/app/study/cards`);
    await page.getByRole('button', { name: /^Show answer/ }).click();
    await shot('card');
    await page.getByRole('link', { name: /Biology lecture 3, from \d:\d\d/ }).click();
    // A card knows the part of the lecture it came from, not the line.
    await patient(page).toHaveURL(/page=\d/);
    await patient(page.getByRole('region', { name: 'Player' })).toBeVisible();
    await expect(page.getByText('Welcome to the lecture on photosynthesis.').first()).toBeVisible();
  });

  test('keeps and removes what makes transcripts, in settings', async ({ page }) => {
    await pretendModel(page);
    await firstRun(page, ['BIOL101']);
    await page.goto('/app/settings#recordings');
    await expect(page.getByText('An hour is about 25 MB')).toBeVisible();
    await page.getByRole('button', { name: 'Download English' }).click();
    await page.getByRole('button', { name: 'Remove English' }).click();
    await expect(page.getByRole('button', { name: 'Download English' })).toBeVisible();
    await expectAccessible(page);
    await expectNoSideScroll(page);
  });

  test('can be deleted and brought back', async ({ page }) => {
    await pretendModel(page, { offered: false });
    await firstRun(page, ['BIOL101']);
    await importTalk(page, 5);
    await page.getByRole('button', { name: 'More', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Delete' }).click();
    await page.getByRole('button', { name: 'Undo' }).last().click();
    await expect(page.getByRole('link', { name: /Biology lecture 3/ }).first()).toBeVisible();
  });
});
