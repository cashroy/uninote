import {
  type AiAvailability, type AiEngine, AiError, BuiltinEngine, type EngineId, GeminiEngine, type GenerateRequest, testGeminiKey,
} from '@uninote/ai';
import type { Database, FileStore } from '@uninote/core';
import { type AccountService, accountService } from '../account/service';

/**
 * AI for the whole app: which engine answers, whether it can, and whether the student has agreed. Every
 * request goes through `run`, so nothing can be sent before they have.
 *
 * All of it is about this device, so it is kept in `db.local` and never syncs. That matters most for the
 * student's own key.
 */

/** One place to stop offering Gemini, if Google's terms turn out not to allow it. See packages/ai/README.md. */
export const GEMINI_OFFERED = true;

export type Choice = Extract<EngineId, 'builtin' | 'gemini'>;
/** Raise a number when what is sent, or where, changes. Everyone is then asked again. */
const TERMS: Record<Choice, number> = { builtin: 2, gemini: 3 };

interface Agreed {
  terms: number;
  at: number;
}
export interface AiView {
  engine: Choice;
  hasKey: boolean;
  /** When the student agreed to use each engine, or null. */
  agreed: Record<Choice, number | null>;
  /** Null while finding out. */
  state: AiAvailability | null;
}

const AREA = 'ai';

export class AiService {
  private view: AiView = { engine: 'builtin', hasKey: false, agreed: { builtin: null, gemini: null }, state: null };
  private readonly listeners = new Set<() => void>();
  private readonly engines: Record<Choice, AiEngine>;
  private readonly db: Database;
  private readonly account: AccountService;
  private readonly ready: Promise<void>;
  /** Only the newest look at what is available counts. */
  private looking = 0;
  private seen = '';

  constructor(db: Database, files: FileStore) {
    this.db = db;
    this.account = accountService(db, files);
    this.engines = {
      builtin: new BuiltinEngine({
        signedIn: () => this.account.get().phase === 'signed-in', desktop: !!window.uninote,
        onAllowance: (allowance) => this.view.engine === 'builtin' && this.view.state?.ok && this.set({ state: { ...this.view.state, allowance } }),
      }),
      gemini: new GeminiEngine({ key: () => this.key() }),
    };
    this.ready = this.load();
    this.account.subscribe(() => {
      const { phase } = this.account.get();
      if (phase !== this.seen && this.listeners.size) void this.look();
      this.seen = phase;
    });
    const again = () => void (this.listeners.size && this.look());
    addEventListener('online', again);
    addEventListener('offline', again);
  }

  readonly get = () => this.view;
  /** Asking what is available only happens while something on screen needs to know. */
  readonly subscribe = (listener: () => void) => {
    if (!this.listeners.size) void this.look();
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };
  private set(patch: Partial<AiView>) {
    this.view = { ...this.view, ...patch };
    for (const listener of [...this.listeners]) listener();
  }

  private key = () => (GEMINI_OFFERED ? this.db.local.get<string>(AREA, 'gemini-key').then((k) => k || undefined) : Promise.resolve(undefined));

  private async load() {
    const agreed = async (id: Choice) => {
      const saved = await this.db.local.get<Agreed>(AREA, `agreed-${id}`);
      return saved?.terms === TERMS[id] ? saved.at : null;
    };
    const [key, engine, builtin, gemini] = await Promise.all([this.key(), this.db.local.get<Choice>(AREA, 'engine'), agreed('builtin'), agreed('gemini')]);
    this.set({ hasKey: !!key, engine: key && engine === 'gemini' ? 'gemini' : 'builtin', agreed: { builtin, gemini } });
    await this.account.ready;
  }

  /** Finds out again whether AI can be used. */
  async look(): Promise<AiAvailability> {
    const turn = ++this.looking;
    await this.ready;
    const { engine } = this.view;
    const state = await this.engines[engine].availability('answer').catch((): AiAvailability => ({ ok: false, reason: 'offline' }));
    if (turn === this.looking) this.set({ state });
    return state;
  }

  get maxInput() {
    return this.engines[this.view.engine].maxInput;
  }

  async run<T>(request: GenerateRequest<T>): Promise<T> {
    await this.ready;
    const { engine, agreed } = this.view;
    if (!agreed[engine]) throw new AiError('failed', 'Nothing is sent before the student agrees');
    try {
      if (navigator.onLine === false) throw new AiError('offline');
      return await this.engines[engine].generate(request);
    } catch (error) {
      if (error instanceof AiError && ['offline', 'signed-out', 'not-set-up', 'allowance-used'].includes(error.problem)) void this.look();
      throw error;
    }
  }

  async agree(engine: Choice) {
    const at = Date.now();
    await this.db.local.set(AREA, `agreed-${engine}`, { terms: TERMS[engine], at } satisfies Agreed);
    this.set({ agreed: { ...this.view.agreed, [engine]: at } });
  }
  async withdraw(engine: Choice) {
    await this.db.local.set(AREA, `agreed-${engine}`, null);
    this.set({ agreed: { ...this.view.agreed, [engine]: null } });
  }

  async use(engine: Choice) {
    await this.db.local.set(AREA, 'engine', engine);
    this.set({ engine, state: null });
    await this.look();
  }

  /** Tries the key with Google first, and throws an `AiError` when it does not work. */
  async saveKey(key: string) {
    await testGeminiKey(key);
    await this.db.local.set(AREA, 'gemini-key', key);
    this.set({ hasKey: true });
    await this.use('gemini');
  }
  async removeKey() {
    await this.db.local.set(AREA, 'gemini-key', null);
    await this.withdraw('gemini');
    this.set({ hasKey: false });
    await this.use('builtin');
  }
}

let current: AiService | undefined;
export const aiService = (db: Database, files: FileStore) => (current ??= new AiService(db, files));
