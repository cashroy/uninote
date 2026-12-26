import { IDBFactory } from 'fake-indexeddb';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  chooseLibrary, currentLibrary, finishRemovals, FIRST_LIBRARY, libraryFolder, linkLibrary, listLibraries, newLibrary, openDatabase, removeLibrary,
} from '../src/index';
import './helpers';

const ALEX = { id: '1', email: 'alex@example.com' };
const SAM = { id: '2', email: 'sam@example.com' };
beforeEach(() => void (globalThis.indexedDB = new IDBFactory()));

const addPaper = async (name: string, paper: string) => {
  const db = await openDatabase({ name });
  await db.papers.create({ name: paper });
  db.close();
};
const papers = async (name: string) => {
  const db = await openDatabase({ name });
  const names = (await db.papers.list()).map((p) => p.name);
  db.close();
  return names;
};

describe('libraries on this device', () => {
  it('starts with the one everybody has, in its original place', async () => {
    expect(await currentLibrary()).toBe(FIRST_LIBRARY);
    expect(await listLibraries()).toEqual([{ name: FIRST_LIBRARY, account: null }]);
    expect(libraryFolder(FIRST_LIBRARY)).toBe('files');
  });

  it('keeps two people apart, and can go back', async () => {
    await linkLibrary(FIRST_LIBRARY, ALEX);
    await addPaper(FIRST_LIBRARY, 'COMPX101');
    const theirs = await newLibrary(SAM);
    await chooseLibrary(theirs);
    expect(await currentLibrary()).toBe(theirs);
    expect(await papers(theirs)).toEqual([]);
    expect(libraryFolder(theirs)).not.toBe(libraryFolder(FIRST_LIBRARY));
    expect(await listLibraries()).toEqual(expect.arrayContaining([{ name: FIRST_LIBRARY, account: ALEX }, { name: theirs, account: SAM }]));
    await chooseLibrary(FIRST_LIBRARY);
    expect(await papers(await currentLibrary())).toEqual(['COMPX101']);
  });

  it('does not lose the first library when another is added before it was ever written down', async () => {
    const theirs = await newLibrary(SAM);
    expect((await listLibraries()).map((l) => l.name).sort()).toEqual([FIRST_LIBRARY, theirs].sort());
  });

  it('removes only the one asked for, and starts an empty one in its place', async () => {
    await addPaper(FIRST_LIBRARY, 'COMPX101');
    const theirs = await newLibrary(SAM);
    await addPaper(theirs, 'STATS111');
    await chooseLibrary(theirs);
    await removeLibrary(theirs);
    const next = await currentLibrary();
    expect([FIRST_LIBRARY, theirs]).not.toContain(next);
    // Until the next start, nothing is gone.
    expect(await papers(theirs)).toEqual(['STATS111']);
    await finishRemovals();
    const names = (await indexedDB.databases()).map((d) => d.name);
    expect(names).not.toContain(theirs);
    expect(await papers(FIRST_LIBRARY)).toEqual(['COMPX101']);
    // Doing it again must not touch anything.
    await addPaper(next, 'NEW');
    await finishRemovals();
    expect(await papers(next)).toEqual(['NEW']);
  });

  it('also clears what is kept elsewhere, and tries again when that fails', async () => {
    const theirs = await newLibrary(SAM);
    await addPaper(theirs, 'STATS111');
    await removeLibrary(theirs);
    const cleared: string[] = [];
    await finishRemovals(() => Promise.reject(new Error('Locked')));
    expect((await indexedDB.databases()).map((d) => d.name)).not.toContain(theirs);
    await finishRemovals(async (name) => cleared.push(name));
    await finishRemovals(async (name) => cleared.push(name));
    expect(cleared).toEqual([theirs]);
  });

  it('leaves the current library alone when removing another', async () => {
    const theirs = await newLibrary(SAM);
    await removeLibrary(theirs);
    expect(await currentLibrary()).toBe(FIRST_LIBRARY);
  });
});
