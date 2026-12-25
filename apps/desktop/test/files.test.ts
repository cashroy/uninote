import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { CHUNK, filesIn, Shelf } from '../src/shelf';

vi.mock('electron', () => ({ app: {}, dialog: {}, ipcMain: {} }));
const { placeOf, readLibrary, walk, withPlaces } = await import('../src/v1');
const made: string[] = [];
const folder = () => {
  made.push(mkdtempSync(path.join(tmpdir(), 'uninote-')));
  return made.at(-1)!;
};
afterAll(() => made.forEach((f) => rmSync(f, { recursive: true, force: true, maxRetries: 3 })));

describe('files the page may read', () => {
  it('reads by name in pieces, and never says where a file is', async () => {
    const [shelf, at] = [new Shelf(), path.join(folder(), 'a.bin')];
    writeFileSync(at, Buffer.alloc(CHUNK + 5, 7));
    const file = (await shelf.put(at))!;
    expect(file).toMatchObject({ name: 'a.bin', size: CHUNK + 5 });
    expect(JSON.stringify(file)).not.toContain('uninote-');
    expect((await shelf.read(file.ref, 0))!.length).toBe(CHUNK);
    expect((await shelf.read(file.ref, CHUNK))!.length).toBe(5);
    expect((await shelf.read(file.ref, CHUNK + 5))!.length).toBe(0);
  });
  it('refuses anything else', async () => {
    const [shelf, dir] = [new Shelf(), folder()];
    const at = path.join(dir, 'a.txt');
    writeFileSync(at, 'one');
    const { ref } = (await shelf.put(at))!;
    for (const [r, o] of [[at, 0], ['nope', 0], [ref, -1], [ref, 1.5], [ref, 99], [ref, '0'], [null, 0], [{}, 0]]) expect(await shelf.read(r, o)).toBeNull();
    expect(await shelf.put(dir)).toBeNull();
    expect(await shelf.put(path.join(dir, 'gone'))).toBeNull();
    writeFileSync(at, 'two!');
    expect(await shelf.read(ref, 0)).toBeNull();
    shelf.forget([ref]);
    expect(await shelf.read(ref, 0)).toBeNull();
  });
  it('finds files in a command line, but not options or addresses', () => {
    expect(filesIn(['--flag', 'notes.pdf', '', 'app://uninote/x', 'https://a.b/c.pdf'], path.resolve('/here'))).toEqual([path.resolve('/here/notes.pdf')]);
    if (process.platform === 'win32') expect(filesIn(['C:\\x\\a.pdf'], 'D:\\')).toEqual(['C:\\x\\a.pdf']);
  });
});

describe('reading a version 1 library', () => {
  it.each([
    ['C:\\Users\\Sam\\AppData\\Roaming\\UniNote\\library\\2026\\A\\x.pdf', 'library/2026/A/x.pdf'], ['/Users/library/Library/Application Support/UniNote/library/2026/x.pdf', 'library/2026/x.pdf'],
    ['/old/place/library/2026/x.pdf', 'library/2026/x.pdf'], ['/UniNote/library/../../secret', null], ['C:\\Windows\\win.ini', null], ['/UniNote/library', null], [null, null], [4, null],
    ['/UniNote/library/2026/UniNote/library/x.pdf', 'library/x.pdf'],
  ])('cuts %s down to %s', (address, place) => expect(placeOf(address)).toBe(place));

  function library() {
    const root = folder();
    mkdirSync(path.join(root, 'library/2026/A/COMPX101/Notes'), { recursive: true });
    mkdirSync(path.join(root, 'text'));
    writeFileSync(path.join(root, 'library/2026/A/COMPX101/Notes/a.md'), 'hello');
    writeFileSync(path.join(root, 'text/d1.txt'), 'hello');
    writeFileSync(path.join(root, 'settings.json'), JSON.stringify({ theme: 'dark', githubToken: 'ghp_secret', geminiKey: 'AIza-secret', dateFormat: 'dmy' }));
    writeFileSync(path.join(root, 'library.json'), JSON.stringify({ years: [], docs: [{ id: 'd1', absPath: path.join(root, 'library/2026/A/COMPX101/Notes/a.md'), textPath: path.join(root, 'text/d1.txt') }] }));
    return root;
  }
  const all = (dir: string): string[] => readdirSync(dir, { withFileTypes: true, recursive: true }).filter((e) => e.isFile()).map((e) => path.join(e.parentPath, e.name)).map((f) => `${f} ${statSync(f).mtimeMs} ${readFileSync(f, 'hex')}`);

  it('gives the page the list, the files and two settings, and changes nothing', async () => {
    const [root, shelf] = [library(), new Shelf()];
    const before = all(root);
    const result = await readLibrary(root, shelf);
    if (!result.ok) throw new Error(result.reason);
    expect(result.found).toMatchObject({ settings: { theme: 'dark', dateFormat: 'dmy' }, library: { docs: [{ absPath: 'library/2026/A/COMPX101/Notes/a.md', textPath: null }] } });
    expect(Object.keys(result.found.files)).toEqual(['library/2026/A/COMPX101/Notes/a.md']);
    expect(JSON.stringify(result)).not.toMatch(/secret|Temp|tmp|\\\\/i);
    expect(all(root)).toEqual(before);
  });
  it('waits for version 1 to finish writing its list', async () => {
    const root = library();
    const whole = readFileSync(path.join(root, 'library.json'), 'utf8');
    writeFileSync(path.join(root, 'library.json'), whole.slice(0, 20));
    setTimeout(() => writeFileSync(path.join(root, 'library.json'), whole), 40);
    expect((await readLibrary(root, new Shelf(), 50)).ok).toBe(true);
    writeFileSync(path.join(root, 'library.json'), whole.slice(0, 20));
    expect(await readLibrary(root, new Shelf(), 1)).toEqual({ ok: false, reason: 'damaged' });
    expect(await readLibrary(path.join(root, 'nowhere'), new Shelf(), 1)).toEqual({ ok: false, reason: 'none' });
  });
  it('does not follow links out of the folder', async () => {
    const [root, outside] = [library(), folder()];
    writeFileSync(path.join(outside, 'private.txt'), 'x');
    // A junction, which Windows lets anyone make.
    symlinkSync(outside, path.join(root, 'library', 'out'), 'junction');
    const { files, unreadable } = await walk(root, 'library');
    expect(files.map((f) => f.place)).toEqual(['library/2026/A/COMPX101/Notes/a.md']);
    expect(unreadable).toEqual(['library/out']);
  });
  it('survives a list that goes round and round', () => {
    const odd: Record<string, unknown> = {};
    odd.self = odd;
    expect(() => withPlaces(odd)).not.toThrow();
  });
});
