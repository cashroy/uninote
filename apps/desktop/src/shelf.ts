import type { DesktopFile } from '@uninote/core';
import { randomUUID } from 'node:crypto';
import { open, stat } from 'node:fs/promises';
import path from 'node:path';

export const CHUNK = 8 * 1024 * 1024;

/**
 * Files the page may read. It gets a made-up name for each and never a path, so it can only read what the student
 * opened, chose, or had in their version 1 library. There is no way to write.
 */
export class Shelf {
  private readonly files = new Map<string, { path: string; size: number; modifiedAt: number }>();

  /** Null when it is not an ordinary file. */
  async put(address: string, name = path.basename(address)): Promise<DesktopFile | null> {
    const found = await stat(address).catch(() => null);
    if (!found?.isFile()) return null;
    const ref = randomUUID();
    const modifiedAt = Math.round(found.mtimeMs);
    this.files.set(ref, { path: address, size: found.size, modifiedAt });
    return { ref, name, size: found.size, modifiedAt };
  }

  async read(ref: unknown, offset: unknown): Promise<Uint8Array | null> {
    const file = typeof ref === 'string' ? this.files.get(ref) : undefined;
    if (!file || typeof offset !== 'number' || !Number.isSafeInteger(offset) || offset < 0 || offset > file.size) return null;
    const handle = await open(file.path, 'r').catch(() => null);
    if (!handle) return null;
    try {
      // Half of one version and half of another would be worse than nothing.
      const now = await handle.stat();
      if (now.size !== file.size || Math.round(now.mtimeMs) !== file.modifiedAt) return null;
      const bytes = new Uint8Array(Math.min(CHUNK, file.size - offset));
      let at = 0;
      while (at < bytes.length) {
        const { bytesRead } = await handle.read(bytes, at, bytes.length - at, offset + at);
        if (!bytesRead) return null;
        at += bytesRead;
      }
      return bytes;
    } catch {
      return null;
    } finally {
      await handle.close();
    }
  }

  forget(refs: Iterable<string>) {
    for (const ref of refs) this.files.delete(ref);
  }
}

/** The files in a command line, such as the one Windows starts the app with for "Open with". */
export function filesIn(argv: readonly string[], folder: string): string[] {
  return argv.filter((a) => a && !a.startsWith('-') && !/^[a-z][a-z\d+.-]+:/i.test(a)).map((a) => path.resolve(folder, a));
}
