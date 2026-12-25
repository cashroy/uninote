import { type AiInput, type AiTask, BUILTIN_MAX_INPUT, buildPrompt, MAX_IMAGE_BYTES, sizeOf, TASKS } from '@uninote/ai/server';
import { type Context, Hono } from 'hono';
import { fromDesktop, sameSiteOnly, whoIsAsking } from '../auth';
import { readBody } from '../body';
import type { App } from '../env';
import { type Ask, countIn, dailyName } from './allowance';
import type { Held, Left, Limits } from './ledger';
import { type AiBinding, estimate, runModel } from './model';

/**
 * The built-in AI allowance. Served under /api/ai.
 *
 * The page sends a task and the student's text, and never a prompt: the words around it are ours, so this
 * cannot be used as a free model for something else. Nothing that was sent or answered is kept or logged.
 * If the count cannot be reached, nothing runs.
 */
export const ai = new Hono<App>();
type C = Context<App>;

const NEURON = 1000;
/** Never above what is free (10,000), whatever the settings say. The gap is for requests that cross midnight. */
const HARD_STOP = 9_500;

function limitsOf(c: C): Limits {
  const setting = (value: string | undefined, usual: number) => (value !== undefined && Number(value) >= 0 ? Number(value) : usual);
  const total = Math.min(setting(c.env.AI_TOTAL_DAILY, 9_000), HARD_STOP);
  return { total: total * NEURON, person: Math.min(setting(c.env.AI_PERSON_DAILY, 400), total) * NEURON, running: 2 };
}

const isLocal = (c: C) => ['localhost', '127.0.0.1'].includes(new URL(c.env.PUBLIC_ORIGIN ?? c.req.url).hostname);

async function modelOf(c: C): Promise<AiBinding | undefined> {
  if (c.env.AI_OFF === '1') return undefined;
  // Only for local development, like the pretend Google. It can never answer a real site.
  if (c.env.FAKE_AI === '1' && isLocal(c)) return { run: (await import('./pretend')).run };
  return c.env.AI;
}

const count = <R>(c: C, ask: Ask) => countIn<R>(c.env.AI_ALLOWANCE!, 'allowance', ask);
const nameFor = (account: string, secret: string) => dailyName(account, secret, 'ai-allowance');

/** In whole neurons, which is all the page needs. */
const shown = ({ left, limit, resetsAt }: Left) => ({ left: Math.floor(left / NEURON), limit: limit / NEURON, resetsAt });

const string = (value: unknown, max: number): string => (typeof value === 'string' ? value.slice(0, max) : '');

/** Takes only what is known, so that nothing else in the request can reach the prompt. */
function readRequest(body: unknown): { task: AiTask; input: AiInput; image?: { type: string; data: string }; retry?: string } | undefined {
  const { task, input, image, retry } = (body ?? {}) as Record<string, unknown>;
  if (typeof task !== 'string' || !Object.hasOwn(TASKS, task) || TASKS[task as AiTask]!.audio || !input || typeof input !== 'object') return undefined;
  const { request, passages, count: wanted, today, termStart } = input as Record<string, unknown>;
  const list = (Array.isArray(passages) ? passages : []).slice(0, 200).map((p: Record<string, unknown> | null) => ({
    itemId: '', title: string(p?.title, 200), page: Number.isInteger(p?.page) ? Number(p!.page) : null, text: string(p?.text, BUILTIN_MAX_INPUT + 1),
  }));
  const picture = image as { type?: unknown; data?: unknown } | undefined;
  const wantsPicture = !!TASKS[task as AiTask]!.images;
  if (wantsPicture !== !!picture) return undefined;
  if (picture && (!/^image\/(jpeg|png|webp)$/.test(String(picture.type)) || typeof picture.data !== 'string' || !/^[A-Za-z0-9+/]+={0,2}$/.test(picture.data))) return undefined;
  return {
    task: task as AiTask,
    input: { request: string(request, 2000), passages: list, ...(Number.isFinite(wanted) ? { count: Number(wanted) } : {}), today: string(today, 10), termStart: string(termStart, 10) },
    ...(picture ? { image: { type: String(picture.type), data: String(picture.data) } } : {}),
    ...(retry ? { retry: string(retry, 200) } : {}),
  };
}

ai.use('*', async (c, next) => {
  if (!sameSiteOnly(c) && !fromDesktop(c)) return c.json({ error: 'wrong_origin' }, 403);
  await next();
});

/** What is left today. */
ai.post('/status', async (c) => {
  if (!(await modelOf(c)) || !c.env.AI_ALLOWANCE || !c.env.AUTH_KEYS) return c.json({ error: 'not_set_up' }, 503);
  const who = await whoIsAsking(c);
  if (!who) return c.json({ error: 'signed_out' }, 401);
  const limits = limitsOf(c);
  const left = await count<Left & { everyone: boolean }>(c, { do: 'look', person: await nameFor(who.id, c.env.AUTH_KEYS), limits });
  return c.json({ allowance: shown(left), ...(left.left < NEURON ? { error: 'allowance_used', resetsAt: left.resetsAt, everyone: left.everyone } : {}) });
});

ai.post('/generate', async (c) => {
  const model = await modelOf(c);
  if (!model || !c.env.AI_ALLOWANCE || !c.env.AUTH_KEYS) return c.json({ error: 'not_set_up' }, 503);
  const who = await whoIsAsking(c);
  if (!who) return c.json({ error: 'signed_out' }, 401);
  const body = await readBody(c, Math.ceil(MAX_IMAGE_BYTES * 1.4) + BUILTIN_MAX_INPUT * 2);
  if (body === 'too-long') return c.json({ error: 'too_long' }, 413);
  const asked = readRequest(body);
  if (!asked) return c.json({ error: 'bad_request' }, 400);
  if (sizeOf(asked.input) > BUILTIN_MAX_INPUT || (asked.image?.data.length ?? 0) > MAX_IMAGE_BYTES * 1.4) return c.json({ error: 'too_long' }, 413);

  const prompt = buildPrompt(asked.task, asked.input, asked.retry);
  const limits = limitsOf(c);
  const person = await nameFor(who.id, c.env.AUTH_KEYS);
  const id = crypto.randomUUID();
  const held = await count<Held>(c, { do: 'hold', hold: { id, person, ...estimate(prompt, !!asked.image) }, limits });
  if (!held.ok) {
    if (held.reason === 'running') return c.json({ error: 'busy', allowance: shown(held) }, 429);
    return c.json({ error: 'allowance_used', resetsAt: held.resetsAt, everyone: held.reason === 'everyone', allowance: shown(held) }, 429);
  }

  // Carries on if the student closes the page, or what it cost would never be written down.
  const work = (async () => {
    const outcome = await runModel(model, prompt, asked.image);
    const left = await count<Left>(c, { do: 'settle', id, person, cost: outcome.cost, limits, ...(!outcome.ok && outcome.error === 'used-up' ? { close: true } : {}) });
    return { outcome, left };
  })();
  try {
    c.executionCtx.waitUntil(work.catch(() => undefined));
  } catch {
    // Outside Cloudflare, in tests and local development, there is no such thing.
  }
  const { outcome, left } = await work;
  if (outcome.ok) return c.json({ text: outcome.text, allowance: shown(left) });
  if (outcome.error === 'used-up') return c.json({ error: 'allowance_used', resetsAt: left.resetsAt, everyone: true }, 429);
  if (outcome.error === 'refused') return c.json({ error: 'refused', allowance: shown(left) }, 422);
  return c.json({ error: 'busy', allowance: shown(left) }, 503);
});
