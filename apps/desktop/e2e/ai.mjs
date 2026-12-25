// AI in the desktop app: the free one through the site, and the student's own keys, all against pretend services.
// Checks that keys are encrypted on disk, go only to their owner, and can never be read by the page.
import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { begin, browser, open, pretend, serve, shot, test, withDrive } from './app.mjs';

const KEYS = { Gemini: 'made-up-gemini-key-0000', Claude: 'made-up-claude-key-0000' };
const seen = [];
const calendars = [];
const answer = JSON.stringify({ covered: true, parts: [{ text: 'It is a queue.', sources: [{ source: 'S1', quote: 'A queue holds what is waiting' }] }] });
const owners = await serve(async (request, response) => {
  let body = '';
  for await (const part of request) body += part;
  const json = (status, value) => response.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(value));
  if (request.url.startsWith('/calendar/export_execute.php')) {
    calendars.push(request.headers);
    return response.writeHead(200, { 'content-type': 'text/calendar' }).end('BEGIN:VCALENDAR\r\nVERSION:2.0\r\nEND:VCALENDAR\r\n');
  }
  const gemini = request.url.startsWith('/gemini');
  const key = gemini ? request.headers['x-goog-api-key'] : (request.headers['x-api-key'] ?? request.headers.authorization?.replace('Bearer ', ''));
  seen.push({ url: request.url, key, body, cookie: request.headers.cookie });
  if (key !== KEYS[gemini ? 'Gemini' : 'Claude']) return json(401, gemini ? { error: { message: 'API key not valid', status: 'UNAUTHENTICATED' } } : { type: 'error', error: { type: 'authentication_error', message: 'invalid' } });
  if (request.method === 'GET') return json(200, gemini ? { models: [] } : { data: [], has_more: false, first_id: null, last_id: null });
  if (gemini) return json(200, { status: 'completed', steps: [{ type: 'model_output', content: [{ type: 'text', text: answer }] }] });
  response.writeHead(200, { 'content-type': 'text/event-stream' });
  for (const event of [
    { type: 'message_start', message: { id: 'm', type: 'message', role: 'assistant', model: 'claude', content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } } },
    { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } }, { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: answer } }, { type: 'content_block_stop', index: 0 },
    { type: 'message_delta', delta: { stop_reason: 'end_turn', stop_sequence: null }, usage: { output_tokens: 9 } }, { type: 'message_stop' },
  ]) response.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
  response.end();
});

await test('AI on the desktop', async (folder, after) => {
  const { url, close } = await pretend(5188);
  after(close);
  after(() => owners.close());
  const data = path.join(folder, 'data');
  const lecture = path.join(folder, 'Week 1 queues.txt');
  writeFileSync(lecture, 'A queue holds what is waiting. The first to arrive is the first to leave.');
  const env = { UNINOTE_FAKE_GOOGLE_URL: `${url}/fake-google`, UNINOTE_SITE_URL: url, UNINOTE_FAKE_GEMINI_URL: `${owners.url}/gemini`, UNINOTE_FAKE_CLAUDE_URL: owners.url, UNINOTE_FAKE_MOODLE_URL: owners.url };
  let { running, page } = await open(data, env, [lecture]);
  after(() => running.close());
  await withDrive(page, env.UNINOTE_FAKE_GOOGLE_URL);
  await begin(page);
  await page.getByRole('dialog').getByText('COMPX101').click();
  await page.getByText('Added 1 file').first().waitFor();
  const ask = async (question) => {
    await page.goto('app://uninote/app/');
    await page.getByRole('combobox', { name: 'Ask, find or drop a file' }).last().fill(question);
    await page.getByRole('option', { name: /^Ask/ }).click();
    await page.getByRole('heading', { level: 1, name: question }).waitFor();
  };

  // The free one says that it needs a sign-in, and works after it.
  await ask('What does a queue hold?');
  await page.getByRole('heading', { name: 'Sign in to use the free AI' }).waitFor();
  await page.goto('app://uninote/app/settings#account');
  await page.getByRole('button', { name: 'Sign in with Google' }).click();
  await browser(running, { email: 'ai@example.com', go: 'yes' });
  await page.getByText('Up to date').waitFor();
  await page.goto('app://uninote/app/settings#ai');
  await page.getByRole('progressbar', { name: 'Left of your free AI today' }).waitFor();
  await ask('What does a queue hold?');
  await page.getByRole('button', { name: 'Agree and continue' }).click();
  await page.getByRole('article', { name: 'Answer' }).waitFor({ timeout: 30_000 });
  assert.equal(seen.length, 0);

  for (const [name, key] of Object.entries(KEYS)) {
    await page.goto('app://uninote/app/settings#ai');
    await page.getByRole('button', { name: `Add a ${name} key` }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Key').fill('made-up-wrong-key-000000');
    await dialog.getByRole('button', { name: 'Save key' }).click();
    await dialog.getByText(/did not accept this key/).waitFor();
    await dialog.getByLabel('Key').fill(key);
    await dialog.getByRole('button', { name: 'Save key' }).click();
    await page.getByRole('button', { name: `Remove ${name} key` }).waitFor();
    await shot(page, `ai-${name.toLowerCase()}`);
    const kept = readFileSync(path.join(data, `${name.toLowerCase()}-key-uninote.bin`), 'latin1');
    assert.ok(!kept.includes(key), 'the key is readable on disk');
    const held = await page.evaluate(async (owner) => JSON.stringify([await window.uninote.ai.hasKey('uninote', owner), Object.entries(localStorage)]), name.toLowerCase());
    assert.match(held, /kept/);
    assert.ok(!held.includes(key));

    seen.length = 0;
    await ask(`What does a queue hold, ${name}?`);
    // Each company has to be agreed to on its own.
    const old = page.getByRole('checkbox', { name: /18 or older/ });
    await page.getByRole('button', { name: 'Agree and continue' }).waitFor();
    assert.equal(seen.length, 0);
    if (await old.count()) await old.check();
    await page.getByRole('button', { name: 'Agree and continue' }).click();
    await page.getByRole('article', { name: 'Answer' }).getByText('It is a queue.').waitFor({ timeout: 30_000 });
    assert.ok(seen.length > 0 && seen.every((s) => s.key === key && !s.url.includes(key) && !s.body.includes(key) && !s.cookie));
  }

  // The page cannot reach these places itself, whatever it tries, and unknown actions are refused.
  const tried = await page.evaluate(async (address) => ({
    direct: await fetch(address).then(() => 'reached', () => 'blocked'),
    unknown: (await window.uninote.ai.send('uninote', 'x1', 'constructor', '{}')).status,
    odd: (await window.uninote.ai.send('uninote', 'x2', 'gemini-generate', JSON.stringify({ model: '../../steal' }))).status,
  }), owners.url);
  assert.deepEqual(tried, { direct: 'blocked', unknown: 400, odd: 400 });

  // The Moodle calendar link, asked from this computer and without cookies.
  const link = `${owners.url}/calendar/export_execute.php?userid=1&authtoken=pretend&preset_what=all&preset_time=recentupcoming`;
  assert.equal((await page.evaluate((l) => window.uninote.calendar(l), link)).ok, true);
  assert.equal((await page.evaluate((l) => window.uninote.calendar(l), `${owners.url}/anything`)).ok, false);
  assert.deepEqual(calendars.map((h) => h.cookie), [undefined]);

  await running.close();
  ({ running, page } = await open(data, env));
  await page.goto('app://uninote/app/settings#ai');
  await page.getByRole('button', { name: 'Remove Claude key' }).click();
  await page.getByRole('button', { name: 'Add a Claude key' }).waitFor();
  assert.equal(existsSync(path.join(data, 'claude-key-uninote.bin')), false);
  await page.getByRole('button', { name: 'Remove Gemini key' }).waitFor();
});
