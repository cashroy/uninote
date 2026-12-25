import {
  type AiAvailability, type AiEngine, AiError, BuiltinEngine, ClaudeEngine, type ClaudeModel, claudeProblem, type EngineId, GeminiEngine, type GenerateRequest,
  isClaudeModel, testGeminiKey,
} from '@uninote/ai';
import type { Database, FileStore } from '@uninote/core';
import { type AccountService, accountService } from '../account/service';
import { askClaude, desktopFetch, libraryAi } from './desktop';

/**
 * AI for the whole app: which engine answers, whether it can, and whether the student has agreed. Every
 * request goes through `run`, so nothing can be sent before they have.
 *
 * All of it is about this device, so it is kept in `db.local` and never syncs. That matters most for the
 * student's own keys. In the desktop app those are not here at all: the main process keeps them, encrypted,
 * for each library apart.
 */

/** One place to stop offering Gemini, if Google's terms turn out not to allow it. See packages/ai/README.md. */
export const GEMINI_OFFERED = true;

/** Claude needs the desktop app, because Anthropic's key must not sit in a web page. */
export const CLAUDE_OFFERED = !!globalThis.window?.uninote?.ai;

export type Choice = EngineId;
export type KeyOwner = Exclude<Choice, 'builtin'>;
/** Raise a number when what is sent, or where, changes. Everyone is then asked again. */
const TERMS: Record<Choice, number> = { builtin: 2, gemini: 3, claude: 1 };

interface Agreed {
  terms: number;
  at: number;
}
export interface AiView {
  engine: Choice;
  /** A Gemini key. */
  hasKey: boolean;
  hasClaudeKey: boolean;
  claudeModel: ClaudeModel;
  /** Keys that this computer cannot keep safely, so they go when the app closes. */
  forNow: KeyOwner[];
  /** When the student agreed to use each engine, or null. */
  agreed: Record<Choice, number | null>;
  /** Null while finding out. */
  state: AiAvailability | null;
}

const AREA = 'ai';

export class AiService {
  private view: AiView = {
    engine: 'builtin', hasKey: false, hasClaudeKey: false, claudeModel: 'claude-opus-5-6', forNow: [], agreed: { builtin: null, gemini: null, claude: null }, state: null,
  };
  private readonly listeners = new Set<() => void>();
  private readonly engines: Record<Choice, AiEngine>;
  private readonly db: Database;
  private readonly account: AccountService;
  private readonly ready: Promise<void>;
  /** Only the newest look at what is available counts. */
  private looking = 0;
  private seen = '';

  private readonly desktop: ReturnType<typeof libraryAi> | undefined;

  constructor(db: Database, files: FileStore) {
    this.db = db;
    const desktop = window.uninote && libraryAi(window.uninote.ai, db.idb.name);
    this.desktop = desktop;
    this.account = accountService(db, files);
    this.engines = {
      builtin: new BuiltinEngine({
        signedIn: () => this.account.get().phase === 'signed-in',
        ...(desktop ? { fetch: desktopFetch(desktop, { status: 'free-status', generate: 'free-generate' }) } : {}),
        onAllowance: (allowance) => this.view.engine === 'builtin' && this.view.state?.ok && this.set({ state: { ...this.view.state, allowance } }),
      }),
      gemini: new GeminiEngine({ key: () => this.key(), ...(desktop ? { fetch: desktopFetch(desktop, { interactions: 'gemini-generate' }) } : {}) }),
      claude: new ClaudeEngine({
        hasKey: async () => !!(await desktop?.hasKey('claude')), model: async () => this.view.claudeModel,
        ask: desktop ? askClaude(desktop) : () => Promise.reject(new AiError('not-set-up')),
      }),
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

  private key = async (): Promise<string | undefined> => {
    if (!GEMINI_OFFERED) return undefined;
    // On the desktop this only says that there is one. The main process puts the real one in.
    if (this.desktop) return (await this.desktop.hasKey('gemini')) ? 'kept-by-the-desktop-app' : undefined;
    return (await this.db.local.get<string>(AREA, 'gemini-key')) || undefined;
  };

  private async load() {
    const agreed = async (id: Choice) => {
      const saved = await this.db.local.get<Agreed>(AREA, `agreed-${id}`);
      return saved?.terms === TERMS[id] ? saved.at : null;
    };
    const [engine, model, builtin, gemini, claude] = await Promise.all([
      this.db.local.get<Choice>(AREA, 'engine'), this.db.local.get<string>(AREA, 'claude-model'), agreed('builtin'), agreed('gemini'), agreed('claude'),
    ]);
    await this.lookForKeys();
    const has = { builtin: true, gemini: this.view.hasKey, claude: this.view.hasClaudeKey };
    this.set({ engine: engine && has[engine] ? engine : 'builtin', agreed: { builtin, gemini, claude }, ...(isClaudeModel(model) ? { claudeModel: model } : {}) });
    await this.account.ready;
  }

  private async lookForKeys() {
    const [key, gemini, claude] = await Promise.all([this.key(), this.desktop?.hasKey('gemini'), this.desktop?.hasKey('claude')]);
    this.set({ hasKey: !!key, hasClaudeKey: !!claude, forNow: [...(gemini === 'session' ? ['gemini' as const] : []), ...(claude === 'session' ? ['claude' as const] : [])] });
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
      if (error instanceof AiError) error.engine = engine;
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

  /** Tries the key with its owner first, and throws an `AiError` when it does not work. */
  async saveKey(owner: KeyOwner, key: string) {
    const { desktop } = this;
    if (desktop) {
      const reply = await desktop.saveKey(owner, key);
      if (owner === 'claude' && reply.status !== 200) throw claudeProblem(reply);
      // The same reading of Google's answer as on the web.
      if (owner === 'gemini') await testGeminiKey(key, async () => (reply.status ? new Response(reply.body, { status: reply.status }) : Promise.reject(new TypeError('Failed to fetch'))));
    } else {
      if (owner !== 'gemini') throw new AiError('not-set-up');
      await testGeminiKey(key);
      await this.db.local.set(AREA, 'gemini-key', key);
    }
    await this.lookForKeys();
    await this.use(owner);
  }
  async removeKey(owner: KeyOwner) {
    if (this.desktop) await this.desktop.removeKey(owner);
    else await this.db.local.set(AREA, 'gemini-key', null);
    await this.withdraw(owner);
    await this.lookForKeys();
    if (this.view.engine === owner) await this.use('builtin');
  }
  async useClaudeModel(model: ClaudeModel) {
    await this.db.local.set(AREA, 'claude-model', model);
    this.set({ claudeModel: model });
  }
}

let current: AiService | undefined;
export const aiService = (db: Database, files: FileStore) => (current ??= new AiService(db, files));
