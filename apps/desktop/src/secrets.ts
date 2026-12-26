import { app, safeStorage } from 'electron';
import { readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

/**
 * Small secrets, encrypted by the operating system. Where it cannot do that safely they are only held in memory, and
 * are gone when the app closes. Nothing here may log a secret, or an error that could repeat one.
 */
export class Secret {
  private value: string | null | undefined;
  private saving: Promise<unknown> = Promise.resolve();
  private readonly name: string;
  constructor(name: string) {
    this.name = name;
  }

  private file = () => path.join(app.getPath('userData'), `${this.name}.bin`);

  async read(): Promise<string | null> {
    await this.saving;
    if (this.value !== undefined) return this.value;
    let found: string | null = null;
    let old = false;
    try {
      const { result, shouldReEncrypt } = await safeStorage.decryptStringAsync(await readFile(this.file()));
      [found, old] = [result, shouldReEncrypt];
    } catch {
      // Missing, or written by another account on this computer. Either way it has to be given again.
    }
    // Something may have been saved while this was reading.
    if (this.value !== undefined) return this.value;
    this.value = found;
    if (old) void this.save(found).catch(() => undefined);
    return found;
  }

  /** Returns whether it will still be here after a restart. */
  save(next: string | null): Promise<boolean> {
    this.value = next;
    const done = this.saving.then(() => this.write(next));
    this.saving = done.catch(() => undefined);
    return done;
  }

  private async write(next: string | null): Promise<boolean> {
    if (next === null || !(await canKeep())) {
      await rm(this.file(), { force: true });
      return false;
    }
    // Written beside it first, so a crash cannot leave half a file.
    await writeFile(`${this.file()}.new`, await safeStorage.encryptStringAsync(next), { mode: 0o600 });
    await rename(`${this.file()}.new`, this.file());
    return true;
  }
}

/** Linux without a keyring offers only a fixed key, which protects nothing. */
export async function canKeep(): Promise<boolean> {
  if (process.platform === 'linux' && safeStorage.getSelectedStorageBackend() === 'basic_text') return false;
  return safeStorage.isAsyncEncryptionAvailable().catch(() => false);
}
