import { checked, offline, toBase64 } from './engine';
import { buildPrompt, GEMINI_MAX_INPUT } from './tasks';
import { AiError, type AiAvailability, type AiEngine, type AiProblem, type AiTask, type GenerateRequest } from './types';

/**
 * Google's Gemini with the student's own key, straight from their device.
 *
 * The key goes in a header, never in an address, and only to Google. It is not kept in this object: it is
 * read each time, so that removing it takes effect at once. Checked against Google's documentation on
 * 24 December 2026; see the README.
 */
const API = 'https://generativelanguage.googleapis.com/v1beta';
/** Current stable models. Handwriting gets the stronger one. */
const model = (task: AiTask) => (task === 'read-handwriting' ? 'gemini-3.8-flash' : 'gemini-3.5-flash-lite');

export interface GeminiOptions {
  key: () => Promise<string | undefined>;
  fetch?: typeof fetch;
  online?: () => boolean;
}

interface Interaction {
  status?: string;
  steps?: { type?: string; content?: { type?: string; text?: string }[] }[];
  error?: { code?: string | number; status?: string; message?: string };
}

export class GeminiEngine implements AiEngine {
  readonly id = 'gemini';
  readonly maxInput = GEMINI_MAX_INPUT;
  private readonly options: GeminiOptions;
  constructor(options: GeminiOptions) {
    this.options = options;
  }

  async availability(): Promise<AiAvailability> {
    if (!(await this.options.key())) return { ok: false, reason: 'not-set-up' };
    if (!(this.options.online ?? (() => navigator.onLine))()) return { ok: false, reason: 'offline' };
    return { ok: true, engine: 'gemini' };
  }

  async generate<T>(request: GenerateRequest<T>): Promise<T> {
    const { task, input, images = [], audio, signal } = request;
    const key = await this.options.key();
    if (!key) throw new AiError('not-set-up');
    const pictures = await Promise.all(images.map(async (i) => ({ type: 'image', data: await toBase64(i), mime_type: i.type })));
    if (audio) pictures.push({ type: 'audio', data: await toBase64(audio), mime_type: audio.type });
    return checked(request, this.maxInput, async (retry) => {
      const prompt = buildPrompt(task, input, retry);
      const response = await (this.options.fetch ?? fetch)(`${API}/interactions`, {
        method: 'POST',
        // No Api-Revision header: Google does not let web pages send it.
        headers: { 'x-goog-api-key': key, 'Content-Type': 'application/json' },
        credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer',
        body: JSON.stringify({
          model: model(task),
          // Without this Google keeps every request and answer, for 1 day on the free tier and 55 on the paid one.
          store: false,
          system_instruction: prompt.system,
          input: [{ type: 'text', text: prompt.user }, ...pictures],
          // Thinking counts toward the limit, so leave room for it.
          generation_config: { max_output_tokens: prompt.maxOutput * 4, thinking_level: 'low' },
          ...(prompt.jsonSchema ? { response_format: { type: 'text', mime_type: 'application/json', schema: prompt.jsonSchema } } : {}),
        }),
        ...(signal ? { signal } : {}),
      }).catch(offline);
      const body = await readBody(response);
      if (!response.ok || body.error) throw problemOf(response.status, body.error);
      const text = (body.steps ?? []).filter((s) => s.type === 'model_output').flatMap((s) => s.content ?? []).map((c) => (c.type === 'text' ? (c.text ?? '') : '')).join('');
      if (!text && body.status !== 'completed') throw new AiError(body.status === 'incomplete' ? 'bad-output' : 'refused');
      return text;
    });
  }
}

/** Some of Google's errors come wrapped in a list. */
async function readBody(response: Response): Promise<Interaction> {
  const body: unknown = await response.json().catch(() => ({}));
  return ((Array.isArray(body) ? body[0] : body) ?? {}) as Interaction;
}

function problemOf(status: number, error: Interaction['error']): AiError {
  const code = `${error?.code ?? ''} ${error?.status ?? ''}`.toLowerCase();
  const message = error?.message ?? '';
  const problem: AiProblem =
    /location is not supported|not available in your country|unsupported.*region/i.test(message) ? 'region'
    : status === 402 || /billing|payment|prepay/i.test(`${code} ${message}`) ? 'billing'
    : status === 429 ? 'allowance-used'
    : status === 401 || status === 403 || /api.key/i.test(message) ? 'key'
    : /safety|recitation|prohibited|blocklist|spii/.test(code) ? 'refused'
    : status >= 500 || status === 408 ? 'busy'
    : 'failed';
  // Google's own words can repeat what was sent, so they are not passed on.
  return new AiError(problem, `Gemini answered ${status} ${code.trim()}`.trim());
}

/** Asks Google for its list of models, which costs nothing and sends nothing of the student's. */
export async function testGeminiKey(key: string, send: typeof fetch = fetch): Promise<void> {
  const response = await send(`${API}/models?pageSize=1`, { headers: { 'x-goog-api-key': key }, credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer' }).catch(offline);
  if (!response.ok) throw problemOf(response.status, (await readBody(response)).error);
}
