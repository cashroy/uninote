import { checked, offline, toBase64 } from './engine';
import { BUILTIN_MAX_INPUT } from './tasks';
import { AiError, type AiAvailability, type AiEngine, type AiProblem, type Allowance, type GenerateRequest } from './types';

export interface BuiltinOptions {
  fetch?: typeof fetch;
  /** Whether someone is signed in on this device, so that nothing is asked of the Worker when not. */
  signedIn: () => boolean;
  /** The desktop app has its own address and sign-in, which the Worker does not take yet. */
  desktop?: boolean;
  online?: () => boolean;
  /** Told what is left after each answer. */
  onAllowance?: (allowance: Allowance) => void;
}

const PROBLEMS: Record<string, AiProblem> = {
  signed_out: 'signed-out', not_set_up: 'not-set-up', not_found: 'not-set-up', allowance_used: 'allowance-used', busy: 'busy', too_long: 'too-long', refused: 'refused',
};

interface Reply {
  text?: string;
  error?: string;
  allowance?: Allowance;
  resetsAt?: number;
  everyone?: boolean;
}

/** The free allowance: our Worker, which passes it to Cloudflare Workers AI. */
export class BuiltinEngine implements AiEngine {
  readonly id = 'builtin';
  readonly maxInput = BUILTIN_MAX_INPUT;
  private readonly options: BuiltinOptions;
  constructor(options: BuiltinOptions) {
    this.options = options;
  }

  private async post(path: string, body: object, signal?: AbortSignal): Promise<Reply> {
    const response = await (this.options.fetch ?? fetch)(`/api/ai/${path}`, {
      method: 'POST', headers: { 'X-UniNote': '1', 'Content-Type': 'application/json' }, body: JSON.stringify(body), credentials: 'same-origin', cache: 'no-store',
      ...(signal ? { signal } : {}),
    }).catch(offline);
    const reply = (await response.json().catch(() => ({}))) as Reply;
    if (reply.allowance) this.options.onAllowance?.(reply.allowance);
    if (response.ok && !reply.error) return reply;
    const problem = PROBLEMS[reply.error ?? ''] ?? (response.status === 404 ? 'not-set-up' : response.status >= 500 ? 'busy' : 'failed');
    throw new AiError(problem, `The AI service answered ${response.status}`, { ...(reply.resetsAt ? { resetsAt: reply.resetsAt } : {}), everyone: !!reply.everyone });
  }

  async availability(): Promise<AiAvailability> {
    const { desktop, signedIn, online = () => navigator.onLine } = this.options;
    if (desktop) return { ok: false, reason: 'not-on-desktop' };
    if (!signedIn()) return { ok: false, reason: 'signed-out' };
    if (!online()) return { ok: false, reason: 'offline' };
    try {
      const { allowance } = await this.post('status', {});
      return { ok: true, engine: 'builtin', ...(allowance ? { allowance } : {}) };
    } catch (error) {
      if (!(error instanceof AiError)) throw error;
      if (error.problem === 'allowance-used') return { ok: false, reason: 'allowance-used', resetsAt: error.resetsAt ?? Date.now() + 3_600_000, everyone: error.everyone };
      if (error.problem === 'offline' || error.problem === 'signed-out') return { ok: false, reason: error.problem };
      return { ok: false, reason: 'not-set-up' };
    }
  }

  async generate<T>(request: GenerateRequest<T>): Promise<T> {
    const { task, input, images = [], signal } = request;
    if (request.audio) throw new AiError('not-set-up', 'The built-in AI takes no audio');
    const image = images[0] && { type: images[0].type, data: await toBase64(images[0]) };
    // The ids of the student's items stay on the device: the Worker has no use for them.
    const passages = input.passages?.map(({ title, page, text }) => ({ title, page, text }));
    return checked(request, this.maxInput, async (retry) => (await this.post('generate', { task, input: { ...input, passages }, image, retry }, signal)).text ?? '');
  }
}
