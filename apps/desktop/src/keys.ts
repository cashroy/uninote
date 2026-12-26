import type { DesktopKeyOwner } from '@uninote/core';
import type { Secret } from './secrets';

/** The names `newLibrary` in packages/core gives. Nothing else may become part of a file name. */
const LIBRARY = /^uninote(-[0-9a-z]{8})?$/;

/** The student's own keys. Each belongs to one library and one company, and has a file of its own. */
export class Keys {
  private readonly held = new Map<string, Secret>();
  /** Goes up when a key is removed, so that one still being tried is not kept after that. */
  private readonly removed = new Map<string, number>();
  private readonly make: (name: string) => Secret;
  constructor(make: (name: string) => Secret) {
    this.make = make;
  }

  /** Checks both, because they come from the page. */
  name(library: unknown, owner: unknown): string {
    if (typeof library !== 'string' || !LIBRARY.test(library)) throw new Error('Not allowed');
    if (owner !== 'gemini' && owner !== 'claude') throw new Error('Not allowed');
    return `${owner satisfies DesktopKeyOwner}-key-${library}`;
  }

  private secret(name: string): Secret {
    let secret = this.held.get(name);
    if (!secret) this.held.set(name, (secret = this.make(name)));
    return secret;
  }

  read = (library: unknown, owner: unknown): Promise<string | null> => this.secret(this.name(library, owner)).read();

  /** Keeps the key if `works` says so, and nobody removed it in the meantime. */
  async save(library: unknown, owner: unknown, key: string, works: () => Promise<boolean>): Promise<void> {
    const name = this.name(library, owner);
    const before = this.removed.get(name);
    if ((await works()) && this.removed.get(name) === before) await this.secret(name).save(key);
  }

  async remove(library: unknown, owner: unknown): Promise<void> {
    const name = this.name(library, owner);
    this.removed.set(name, (this.removed.get(name) ?? 0) + 1);
    await this.secret(name).save(null);
  }
}
