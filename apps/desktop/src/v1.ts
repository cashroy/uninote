import type { DesktopFile, DesktopV1Result } from '@uninote/core';
import { app, dialog } from 'electron';
import { lstat, readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { answer, type Page } from './ipc';
import type { Shelf } from './shelf';

/**
 * Reads a version 1 library. This file must never write, move or delete anything: the originals are the student's
 * only copy until they are sure that everything came over. `settings.json` holds keys and sign-ins, so only two
 * harmless settings are picked out of it.
 */

/** Paths in library.json are whole ones, perhaps from another computer. What counts is the part from `library/` on. */
export function placeOf(address: unknown): string | null {
  if (typeof address !== 'string') return null;
  const parts = address.split(/[\\/]+/);
  // The last one, because the folder that holds everything could be called "library" too.
  const known = parts.findLastIndex((part, i) => part === 'library' && i > 0 && /^uninote/i.test(parts[i - 1]!));
  const at = known >= 0 ? known : parts.indexOf('library');
  const rest = parts.slice(at);
  return at < 0 || rest.length < 2 || rest.some((p) => p === '..' || p === '.' || p.includes('\0')) ? null : rest.join('/');
}

/** The same library with every whole path cut down to its place, so the page never learns the student's folders. */
export function withPlaces(value: unknown, depth = 0): unknown {
  if (depth > 12 || !value || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map((v) => withPlaces(v, depth + 1));
  return Object.fromEntries(Object.entries(value).map(([k, v]) =>
    [k, /^(absPath|materialPath)$/.test(k) ? placeOf(v) : k === 'textPath' ? null : withPlaces(v, depth + 1)]));
}

/** Every ordinary file below a folder. Links are not followed, because they could lead anywhere on the computer. */
export async function walk(root: string, start: string): Promise<{ files: { place: string; path: string }[]; unreadable: string[] }> {
  const files: { place: string; path: string }[] = [];
  const unreadable: string[] = [];
  const visit = async (folder: string, place: string, depth: number): Promise<void> => {
    if (depth > 12) return void unreadable.push(place);
    const entries = await readdir(folder, { withFileTypes: true }).catch(() => null);
    if (!entries) return void unreadable.push(place);
    for (const entry of entries) {
      const next = `${place}/${entry.name}`;
      if (/^(\.DS_Store|Thumbs\.db|desktop\.ini)$/i.test(entry.name)) continue;
      if (entry.isSymbolicLink()) unreadable.push(next);
      else if (entry.isDirectory()) await visit(path.join(folder, entry.name), next, depth + 1);
      else if (entry.isFile()) files.push({ place: next, path: path.join(folder, entry.name) });
    }
  };
  const top = await lstat(path.join(root, start)).catch(() => null);
  if (top?.isDirectory()) await visit(path.join(root, start), start, 0);
  return { files, unreadable };
}

export async function readLibrary(folder: string, shelf: Pick<Shelf, 'put'>, wait = 400): Promise<DesktopV1Result> {
  let library: unknown;
  for (let attempt = 0; ; attempt++) {
    let text: string;
    try {
      text = await readFile(path.join(folder, 'library.json'), 'utf8');
    } catch (error) {
      return { ok: false, reason: (error as NodeJS.ErrnoException).code === 'ENOENT' ? 'none' : 'unreadable' };
    }
    try {
      library = JSON.parse(text.replace(/^\ufeff/, ''));
      break;
    } catch {
      // Version 1 writes straight over this file, so half of it may be there if that is open too.
      if (attempt >= 4) return { ok: false, reason: 'damaged' };
      await new Promise((done) => setTimeout(done, wait));
    }
  }
  if (!library || typeof library !== 'object' || !Array.isArray((library as { years?: unknown }).years)) return { ok: false, reason: 'damaged' };

  const { files, unreadable } = await walk(folder, 'library');
  const found: Record<string, DesktopFile> = Object.create(null) as Record<string, DesktopFile>;
  for (const file of files) {
    const put = await shelf.put(file.path);
    if (put) found[file.place] = put;
    else unreadable.push(file.place);
  }
  const { theme, dateFormat } = await readFile(path.join(folder, 'settings.json'), 'utf8').then((t) => JSON.parse(t) as Record<string, unknown>, () => ({}) as Record<string, unknown>);
  return {
    ok: true,
    found: {
      folder: path.basename(folder), library: withPlaces(library), files: { ...found }, unreadable,
      settings: { ...(typeof theme === 'string' ? { theme } : {}), ...(typeof dateFormat === 'string' ? { dateFormat } : {}) },
    },
  };
}

export function registerV1(page: Page, shelf: Shelf, folder: string | null) {
  let last: string[] = [];
  const read = async (from: string): Promise<DesktopV1Result> => {
    const result = await readLibrary(from, shelf);
    if (result.ok) {
      // Looking again replaces the names given out before.
      shelf.forget(last);
      last = Object.values(result.found.files).map((f) => f.ref);
    }
    return result;
  };
  answer(page, 'v1:look', () => (folder ? read(folder) : { ok: false, reason: 'none' }));
  answer(page, 'v1:pick', async () => {
    const { canceled, filePaths } = await dialog.showOpenDialog(page.window()!, {
      title: 'Choose your version 1 library', message: 'Choose the folder that has library.json in it', buttonLabel: 'Use this folder', properties: ['openDirectory'],
    });
    if (canceled || !filePaths[0]) return { ok: false, reason: 'cancelled' };
    // People may well choose the folder around it.
    const inside = await read(filePaths[0]);
    return !inside.ok && inside.reason === 'none' ? read(path.join(filePaths[0], 'UniNote')) : inside;
  });
}

/** Where version 1 keeps its library, on every system. */
export const v1Folder = () => path.join(app.getPath('appData'), 'UniNote');
