import {
  chooseLibrary, type Database, type FileStore, type GoogleAccount, libraryFolder, type LibraryEntry, linkLibrary, listLibraries, newLibrary, openDatabase,
  openFileStore, removeLibrary,
} from '@uninote/core';
import {
  createSyncEngine, keepsOffline, linkAccount, linkedAccount, mergeLibraries, setKeepOffline, SyncError, type SyncEngine, type SyncState, type Usage,
} from '@uninote/sync';
import { keepStorage } from '../../app/storage';
import { type GoogleSignIn, googleSignIn, type SignInResult } from './google';

export interface Contents {
  papers: number;
  notes: number;
  files: number;
  tasks: number;
}

/** Someone signed in, and only the student can say whose notes these are. */
export type Choice =
  /** Notes were made here before signing in, and the account already has notes of its own. */
  | { kind: 'add-or-separate'; account: GoogleAccount; here: Contents }
  /** The notes here belong to someone else. */
  | { kind: 'other-person'; account: GoogleAccount; owner: string };

export interface AccountView {
  /** `signed-out` covers never signed in too. */
  phase: 'loading' | 'signed-out' | 'signing-in' | 'choosing' | 'signed-in';
  /** Whose notes these are. Stays after signing out, when the notes were kept. */
  account: GoogleAccount | null;
  choice: Choice | null;
  sync: SyncState;
  /** How the last try to sign in ended, when it did not work. */
  problem: Exclude<SignInResult, 'ok' | 'leaving'> | null;
  keepOffline: boolean;
  /** Other libraries on this device. */
  others: LibraryEntry[];
}

interface Remembered {
  account: GoogleAccount;
  signedIn: boolean;
}

const AREA = 'account';

/** Sign-in and sync for the library that is open. One for the whole window, whatever is on screen. */
export class AccountService {
  private readonly db: Database;
  private readonly files: FileStore;
  private readonly google: GoogleSignIn;
  private readonly listeners = new Set<() => void>();
  private engine: SyncEngine | null = null;
  private view: AccountView = {
    phase: 'loading', account: null, choice: null, sync: { status: 'off' }, problem: null, keepOffline: false, others: [],
  };
  readonly ready: Promise<void>;

  constructor(db: Database, files: FileStore, google = googleSignIn()) {
    this.db = db;
    this.files = files;
    this.google = google;
    addEventListener('online', () => this.engine?.wake());
    addEventListener('offline', () => this.engine?.wake());
    document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && this.engine?.wake());
    this.ready = this.load();
  }

  readonly get = () => this.view;
  readonly subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  private set(patch: Partial<AccountView>) {
    this.view = { ...this.view, ...patch };
    for (const listener of [...this.listeners]) listener();
  }

  private async load() {
    const saved = await this.db.local.get<Remembered>(AREA, 'me');
    const others = (await listLibraries()).filter((l) => l.name !== this.db.idb.name);
    this.set({ phase: saved?.signedIn ? 'signed-in' : 'signed-out', account: saved?.account ?? null, keepOffline: await keepsOffline(this.db), others });
    if (saved?.signedIn) this.start(saved.account);
  }

  private createEngine(account: GoogleAccount): SyncEngine {
    const { google } = this;
    return createSyncEngine({
      db: this.db, files: this.files, tokens: google, accountId: account.id,
      drive: {
        // Every request gets its token first, and the pretend Google's address comes with the token.
        fetch: (address, init) => fetch(google.driveUrl ? String(address).replace('https://www.googleapis.com', google.driveUrl) : address, init),
      },
    });
  }

  private start(account: GoogleAccount) {
    this.engine?.stop();
    const engine = (this.engine = this.createEngine(account));
    engine.onState((sync) => this.engine === engine && this.set({ sync }));
    this.files.source = (hash) => engine.fetchFile(hash);
    this.set({ phase: 'signed-in', account, choice: null, problem: null, sync: engine.state });
    engine.start();
  }

  // ---- Signing in ----

  async signIn() {
    this.set({ phase: 'signing-in', problem: null });
    // The right account comes first when signing in again.
    const result = await this.google.signIn(this.view.account?.email);
    if (result === 'leaving') return;
    await this.returned(result);
  }

  cancelSignIn() {
    this.google.cancel();
  }

  /** Back from Google. On the web this is a new page. */
  async returned(result: SignInResult) {
    await this.ready;
    if (result !== 'ok') {
      return this.set({ phase: await this.phaseBefore(), problem: result === 'leaving' ? null : result });
    }
    this.set({ phase: 'signing-in', problem: null });
    try {
      await this.arrive(await this.google.whoami());
    } catch (error) {
      this.set({ phase: await this.phaseBefore(), problem: error instanceof SyncError && error.problem === 'offline' ? 'offline' : 'failed' });
    }
  }

  private async phaseBefore() {
    return (await this.db.local.get<Remembered>(AREA, 'me'))?.signedIn ? 'signed-in' : 'signed-out';
  }

  private async arrive(account: GoogleAccount) {
    const linked = await linkedAccount(this.db);
    if (linked === account.id) return this.belong(account);
    if (linked) return this.set({ phase: 'choosing', choice: { kind: 'other-person', account, owner: this.view.account?.email ?? '' } });

    const own = await this.libraryOf(account);
    const here = await this.contents();
    if (!own && !(await this.hasDriveData(account))) return this.belong(account);
    if (!(await this.isEmpty())) return this.set({ phase: 'choosing', choice: { kind: 'add-or-separate', account, here } });
    // Nothing to lose here, so go to the notes this account already has. Joining with this library
    // instead would put settings nobody chose over the ones they did choose, because these are newer.
    await this.openLibraryOf(account);
    await removeLibrary(this.db.idb.name);
    this.reopen();
  }

  private async hasDriveData(account: GoogleAccount): Promise<boolean> {
    const probe = this.createEngine(account);
    try {
      return await probe.hasRemoteData();
    } finally {
      probe.stop();
    }
  }

  private async libraryOf(account: GoogleAccount) {
    return (await listLibraries()).find((l) => l.account?.id === account.id && l.name !== this.db.idb.name);
  }

  private async contents(): Promise<Contents> {
    const [papers, notes, files, tasks] = await Promise.all([this.db.papers.list(), this.db.notes.list(), this.db.files.list(), this.db.tasks.list()]);
    return { papers: papers.length, notes: notes.length, files: files.length, tasks: tasks.length };
  }

  /** Whether there is nothing here to lose. Every table counts, including ones added later. Settings alone do not. */
  private async isEmpty(): Promise<boolean> {
    const { log } = this.db;
    for (const table of log.tables()) {
      if (table === 'settings') continue;
      for (let after: string | null = null; ; ) {
        const page = await log.page(table, after, 100);
        if (page.some((r) => !r.deletedAt)) return false;
        if (!page.length) break;
        after = page.at(-1)!.id;
      }
    }
    return true;
  }

  /** This library is this account's from now on. */
  private async belong(account: GoogleAccount) {
    await this.link(this.db, account);
    this.set({ keepOffline: await keepsOffline(this.db) });
    void keepStorage();
    this.start(account);
  }

  private async link(db: Database, account: GoogleAccount) {
    const first = (await linkedAccount(db)) === null;
    await linkAccount(db, account.id);
    await linkLibrary(db.idb.name, { id: account.id, email: account.email });
    // Computers have the room, and people expect a desktop app to have their files on a plane.
    if (first && window.uninote) await setKeepOffline(db, true);
    await db.local.set(AREA, 'me', { account, signedIn: true } satisfies Remembered);
  }

  /** Mark another library on this device as signed in, ready to be opened. */
  private async remember(name: string, account: GoogleAccount, prepare?: (db: Database, files: FileStore) => Promise<void>) {
    const db = await openDatabase({ name });
    try {
      await prepare?.(db, await openFileStore(db, libraryFolder(name)));
      await this.link(db, account);
    } finally {
      db.close();
    }
  }

  /** Put the notes made here into the account. */
  async addToAccount() {
    const { choice } = this.view;
    if (choice?.kind !== 'add-or-separate') return;
    const own = await this.libraryOf(choice.account);
    if (!own) return this.belong(choice.account);
    await this.remember(own.name, choice.account, (db, files) => mergeLibraries({ db: this.db, files: this.files }, { db, files }));
    await chooseLibrary(own.name);
    await removeLibrary(this.db.idb.name);
    this.reopen();
  }

  /** Open the account's own library, and leave the one here as it is. */
  async openOwnLibrary() {
    const { choice } = this.view;
    if (!choice) return;
    await this.openLibraryOf(choice.account);
    this.reopen();
  }

  private async openLibraryOf(account: GoogleAccount) {
    const name = (await this.libraryOf(account))?.name ?? (await newLibrary({ id: account.id, email: account.email }));
    await this.remember(name, account, async (db) => {
      // Someone signing in to notes they have does not need asking what they study.
      if (!(await db.settings.get('welcomed'))) await db.settings.put('welcomed', { value: true });
    });
    await chooseLibrary(name);
  }

  /** Leave everything as it was before this sign-in. */
  async cancelChoice() {
    await this.google.forget().catch(() => undefined);
    await this.db.local.set(AREA, 'me', this.view.account ? { account: this.view.account, signedIn: false } : null);
    this.set({ phase: 'signed-out', choice: null });
  }

  /** Signed in as someone else in another tab or library: go to that person's notes. */
  async followSignIn() {
    this.engine?.stop();
    this.set({ phase: 'signing-in' });
    await this.returned('ok');
  }

  async openLibrary(name: string) {
    this.engine?.stop();
    await chooseLibrary(name);
    this.reopen('/app/');
  }

  private reopen(at = '/app/settings#account') {
    // Going to the address already open would not load the page again.
    history.replaceState(null, '', at);
    location.reload();
  }

  // ---- Signed in ----

  syncNow = async () => {
    await this.engine?.syncNow({ full: true });
  };

  usage = async (): Promise<Usage | undefined> => this.engine?.usage();

  async setKeepOffline(on: boolean) {
    await setKeepOffline(this.db, on);
    this.set({ keepOffline: on });
    if (on) await this.syncNow();
  }

  /** Whether everything here is safely in Drive. */
  async allSaved(): Promise<boolean> {
    const state = await this.engine?.syncNow();
    return state?.status === 'idle' && !state.waiting && !state.notes.failedFiles && !state.notes.filesElsewhere;
  }

  /** Throws a `SyncError` when this device could not be signed out. */
  async signOut({ removeNotes }: { removeNotes: boolean }): Promise<{ revoked: boolean }> {
    const result = await this.google.signOut();
    this.engine?.stop();
    this.engine = null;
    this.files.source = null;
    await this.db.local.set(AREA, 'me', this.view.account ? { account: this.view.account, signedIn: false } : null);
    this.set({ phase: 'signed-out', sync: { status: 'off' }, problem: null });
    if (removeNotes) {
      await removeLibrary(this.db.idb.name);
      this.reopen('/app/');
    }
    return result;
  }

  async eraseDrive() {
    await this.engine?.eraseDrive();
  }
  async resume() {
    await this.engine?.resume();
  }
}

let current: AccountService | undefined;
export const accountService = (db: Database, files: FileStore) => (current ??= new AccountService(db, files));
