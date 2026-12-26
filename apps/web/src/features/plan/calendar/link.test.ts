import 'fake-indexeddb/auto';
import { type Database, newId, openDatabase } from '@uninote/core';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { forgetLink, importFile, linkStore, refreshLink, siteOf } from './link';

const LINK = 'https://moodle.example.edu/calendar/export_execute.php?userid=1&authtoken=SECRET123&preset_what=all';
const file = (...events: string[]) => `BEGIN:VCALENDAR\r\nPRODID:-//Moodle//EN\r\n${events.join('')}END:VCALENDAR\r\n`;
const essay = 'BEGIN:VEVENT\r\nUID:1@m\r\nSUMMARY:Essay is due\r\nCATEGORIES:HIST100-27A\r\nDTSTART:29990319T040000Z\r\nDTEND:29990319T040000Z\r\nEND:VEVENT\r\n'.replaceAll('2999', '2099');
let db: Database;
const answer = (body: string, status = 200, type = 'text/calendar') => vi.fn(async (..._: Parameters<typeof fetch>) => new Response(body, { status, headers: { 'Content-Type': type } }));
beforeEach(async () => {
  db = await openDatabase({ name: `link-${newId()}` });
  await forgetLink(db);
});
afterEach(() => vi.unstubAllGlobals());

it('knows a calendar link from any Moodle, in any folder', () => {
  expect(siteOf(LINK)).toBe('moodle.example.edu');
  expect(siteOf(' webcal://uni.example/moodle/calendar/export_execute.php?authtoken=x ')).toBe('uni.example');
  for (const no of ['', 'moodle.example.edu', LINK.replace('https', 'http'), 'https://moodle.example.edu/my/', LINK.replace('authtoken', 'x')]) expect(siteOf(no)).toBeNull();
});

it('sends the link only in the body, syncs first, and keeps it out of everything that syncs', async () => {
  const fetch = answer(file(essay));
  vi.stubGlobal('fetch', fetch);
  const order: string[] = [];
  const { result } = await refreshLink(db, LINK, async () => void order.push(`synced with ${(await db.tasks.list()).length}`));
  expect(order).toEqual(['synced with 0']);
  expect(result).toMatchObject({ added: 1, courses: ['HIST100-27A'] });
  const [address, options] = fetch.mock.calls[0]!;
  expect(address).toBe('/api/ics');
  expect(options).toMatchObject({ method: 'POST', body: JSON.stringify({ link: LINK }) });
  expect(linkStore.get()).toMatchObject({ link: LINK, problem: null, courses: ['HIST100-27A'] });

  const holding: string[] = [];
  const tx = db.idb.transaction([...db.idb.objectStoreNames]);
  for (const name of db.idb.objectStoreNames) if (JSON.stringify(await tx.objectStore(name).getAll()).includes('SECRET123')) holding.push(name);
  expect(holding).toEqual(['_local']);
  await forgetLink(db);
  expect(await db.local.get('calendar', 'link')).toBeUndefined();
});

it('a link removed while it is being read stays removed', async () => {
  vi.stubGlobal('fetch', answer(file(essay)));
  await refreshLink(db, LINK, async () => undefined);
  await expect(refreshLink(db, LINK, () => forgetLink(db))).rejects.toThrow('removed');
  expect(linkStore.get()).toBeNull();
  expect(await db.local.get('calendar', 'link')).toBeUndefined();
});

it('says what went wrong without the link, and keeps the plan as it was', async () => {
  vi.stubGlobal('fetch', answer(file(essay)));
  await refreshLink(db, LINK, async () => undefined);
  for (const [error, words] of [['refused', /did not accept/], ['timeout', /too long/], ['blocked', /Only public/], ['who knows', /not working right now/]] as const) {
    vi.stubGlobal('fetch', answer(JSON.stringify({ error }), 502, 'application/json'));
    await expect(refreshLink(db, LINK, async () => undefined)).rejects.toThrow(words);
    expect(linkStore.get()!.problem).toMatch(words);
    expect(linkStore.get()!.problem).not.toContain('SECRET');
  }
  vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch'); }));
  await expect(refreshLink(db, LINK, async () => undefined)).rejects.toThrow('You are offline');
  expect(await db.tasks.list()).toHaveLength(1);
});

it('a page in place of the calendar, as when the app is served without the Worker, is not read', async () => {
  vi.stubGlobal('fetch', answer('<!doctype html><title>UniNote</title>', 200, 'text/html'));
  await expect(refreshLink(db, LINK, async () => undefined)).rejects.toThrow('not working right now');
  await expect(importFile(db, new Blob(['<!doctype html>']))).rejects.toThrow('not a calendar file');
  await expect(importFile(db, new Blob([new Uint8Array(2_000_001)]))).rejects.toThrow('too large');
});
