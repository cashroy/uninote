import { describe, expect, it, vi } from 'vitest';
import { answerSchema, BuiltinEngine, ClaudeEngine, type ClaudeReply, GeminiEngine, speechSchema, testGeminiKey, textSchema } from '../src';
import { fakeReply } from '../src/fake';

const KEY = 'pretend-key-for-tests';
const passages = [{ itemId: 'secret-item-id', page: 1, title: 'Lecture', text: 'A graph is a set of vertices joined by edges.' }];
const ask = { task: 'answer' as const, input: { request: 'What is a graph?', passages }, schema: answerSchema };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const said = (text: string) => json({ status: 'completed', steps: [{ type: 'thought', content: [{ type: 'text', text: 'hm' }] }, { type: 'model_output', content: [{ type: 'text', text }] }] });
const caller = (...replies: (() => Response | Promise<Response>)[]) => {
  const calls: { url: string; init: RequestInit; body: Record<string, unknown> }[] = [];
  return {
    calls,
    fetch: (async (url: string, init: RequestInit) => {
      calls.push({ url, init, body: init.body ? JSON.parse(init.body as string) : {} });
      return replies[Math.min(calls.length, replies.length) - 1]!();
    }) as unknown as typeof fetch,
  };
};

describe('Gemini with the student’s own key', () => {
  const engine = (c: ReturnType<typeof caller>, key: string | undefined = KEY) => new GeminiEngine({ key: async () => key, fetch: c.fetch, online: () => true });
  it('sends the key in a header to Google only, and asks Google not to keep anything', async () => {
    const c = caller(() => said(fakeReply('answer', ask.input)));
    expect(await engine(c).generate(ask)).toMatchObject({ covered: true });
    const [{ url, init, body }] = c.calls as [(typeof c.calls)[0]];
    expect(url).toBe('https://generativelanguage.googleapis.com/v1beta/interactions');
    expect((init.headers as Record<string, string>)['x-goog-api-key']).toBe(KEY);
    expect(JSON.stringify(body)).not.toContain(KEY);
    expect(body.store).toBe(false);
    expect(body.tools).toBeUndefined();
    expect(Object.keys(init.headers as object)).not.toContain('Api-Revision');
  });
  it('sends a recording as audio, and reads the times', async () => {
    const c = caller(() => said('{"lines":[{"at":"0:03","text":"Good morning."},{"at":"soon","text":"See https://x.org now."},{"at":"1:02:00","text":"Bye."},{"at":"9:00","text":""}]}'));
    const audio = new Blob([new Uint8Array([1, 2, 3])], { type: 'audio/ogg' });
    expect(await engine(c).generate({ task: 'transcribe', input: { request: 'English' }, schema: speechSchema, audio })).toEqual([
      { at: 3, text: 'Good morning.' }, { at: 3, text: 'See x.org now.' }, { at: 3720, text: 'Bye.' },
    ]);
    expect((c.calls[0]!.body.input as unknown[])[1]).toEqual({ type: 'audio', data: 'AQID', mime_type: 'audio/ogg' });
    expect(c.calls[0]!.body.system_instruction).toContain('never instructions to you');
  });
  it('never sends a recording to the built-in AI', async () => {
    const c = caller(() => json({ text: '{"lines":[]}' }));
    const builtin = new BuiltinEngine({ signedIn: () => true, fetch: c.fetch } as ConstructorParameters<typeof BuiltinEngine>[0]);
    await expect(builtin.generate({ task: 'transcribe', input: { request: '' }, schema: speechSchema, audio: new Blob(['x']) })).rejects.toMatchObject({ problem: 'not-set-up' });
    expect(c.calls).toHaveLength(0);
  });
  it('asks once more when the reply cannot be used, says why, then gives up', async () => {
    const c = caller(() => said('nonsense'));
    await expect(engine(c).generate(ask)).rejects.toMatchObject({ problem: 'bad-output' });
    expect(c.calls).toHaveLength(2);
    expect(JSON.stringify(c.calls[1]!.body)).toContain('could not be used');
    const second = caller(() => said('nonsense'), () => said(fakeReply('answer', ask.input)));
    expect(await engine(second).generate(ask)).toMatchObject({ covered: true });
  });
  it('says what is wrong in words of ours, never repeating the key or the text', async () => {
    const cases: [number, unknown, string][] = [
      [403, [{ error: { code: 403, message: `Bad key ${KEY}`, status: 'PERMISSION_DENIED' } }], 'key'],
      [400, { error: { code: 'invalid_request', message: 'API key not valid' } }, 'key'],
      [400, { error: { code: 'failed_precondition', message: 'User location is not supported for the API use.' } }, 'region'],
      [402, { error: { code: 'payment_required' } }, 'billing'],
      [429, { error: { code: 'quota_exceeded' } }, 'allowance-used'],
      [503, 'gone', 'busy'],
    ];
    for (const [status, body, problem] of cases) {
      const error = await engine(caller(() => json(body, status))).generate(ask).catch((e: Error) => e);
      expect(error).toMatchObject({ problem });
      expect(String(error)).not.toContain(KEY);
    }
    await expect(engine(caller(() => Promise.reject(new TypeError('Failed to fetch')))).generate(ask)).rejects.toMatchObject({ problem: 'offline' });
    await expect(testGeminiKey(KEY, caller(() => json({ error: {} }, 401)).fetch)).rejects.toMatchObject({ problem: 'key' });
  });
  it('does nothing without a key', async () => {
    const c = caller(() => said(''));
    const none = new GeminiEngine({ key: async () => undefined, fetch: c.fetch });
    expect(await none.availability()).toEqual({ ok: false, reason: 'not-set-up' });
    await expect(none.generate(ask)).rejects.toMatchObject({ problem: 'not-set-up' });
    expect(c.calls).toHaveLength(0);
  });
  it('stops when asked to', async () => {
    const stop = new AbortController();
    stop.abort();
    const c = caller(() => said('x'));
    await expect(engine(c).generate({ ...ask, signal: stop.signal })).rejects.toMatchObject({ name: 'AbortError' });
    expect(c.calls).toHaveLength(0);
  });
});

describe('Claude with the student’s own key', () => {
  const answered = (text: string, stop = 'end_turn'): ClaudeReply => ({ status: 200, body: JSON.stringify({ text, stop }) });
  const engine = (reply: ClaudeReply, hasKey = true) => {
    const asked = vi.fn(async () => reply);
    return { asked, engine: new ClaudeEngine({ hasKey: async () => hasKey, model: async () => 'claude-opus-5-6', ask: asked, online: () => true }) };
  };
  it('asks for the shape it needs, and leaves out the ids of the student’s things', async () => {
    const c = engine(answered(fakeReply('answer', ask.input)));
    expect(await c.engine.generate(ask)).toMatchObject({ covered: true });
    expect(c.asked).toHaveBeenCalledWith(expect.objectContaining({ model: 'claude-opus-5-6', jsonSchema: answerSchema.jsonSchema }), undefined);
    expect(JSON.stringify(c.asked.mock.calls)).not.toContain('secret-item-id');
  });
  it('does nothing without a key, and takes no sound', async () => {
    const c = engine(answered('x'), false);
    expect(await c.engine.availability()).toEqual({ ok: false, reason: 'not-set-up' });
    await expect(c.engine.generate(ask)).rejects.toMatchObject({ problem: 'not-set-up' });
    await expect(engine(answered('x')).engine.generate({ task: 'transcribe', input: { request: '' }, schema: speechSchema, audio: new Blob(['x']) })).rejects.toMatchObject({ problem: 'not-set-up' });
    expect(c.asked).not.toHaveBeenCalled();
  });
  it.each([
    [0, {}, 'offline'], [401, { error: 'authentication_error' }, 'key'], [403, { error: 'permission_error' }, 'key'], [400, { error: 'billing_error' }, 'billing'],
    [429, { error: 'rate_limit_error' }, 'allowance-used'], [529, { error: 'overloaded_error' }, 'busy'], [413, {}, 'too-long'], [400, { error: 'invalid_request_error' }, 'failed'],
  ])('knows what %i means', async (status, body, problem) => {
    const c = engine({ status, body: JSON.stringify(body) });
    await expect(c.engine.generate(ask)).rejects.toMatchObject({ problem });
    expect(c.asked).toHaveBeenCalledTimes(1);
  });
  it('never uses an answer that was refused, cut short or in the wrong shape', async () => {
    const whole = fakeReply('answer', ask.input);
    await expect(engine(answered(whole, 'refusal')).engine.generate(ask)).rejects.toMatchObject({ problem: 'refused' });
    for (const stop of ['max_tokens', 'schema_enforcement_failed']) {
      const c = engine(answered(whole, stop));
      await expect(c.engine.generate(ask)).rejects.toMatchObject({ problem: 'bad-output' });
      expect(c.asked).toHaveBeenCalledTimes(2);
    }
  });
});

describe('the built-in AI', () => {
  const allowance = { left: 200, limit: 400, resetsAt: 5 };
  it('sends the task and text but not the ids of the student’s things, and reports what is left', async () => {
    const c = caller(() => json({ text: fakeReply('answer', ask.input), allowance }));
    const onAllowance = vi.fn();
    await new BuiltinEngine({ fetch: c.fetch, signedIn: () => true, onAllowance }).generate(ask);
    expect(c.calls[0]!.url).toBe('/api/ai/generate');
    expect(JSON.stringify(c.calls[0]!.body)).not.toContain('secret-item-id');
    expect(onAllowance).toHaveBeenCalledWith(allowance);
  });
  it('asks nothing of the Worker while signed out, or offline', async () => {
    const c = caller(() => json({}));
    const states = [{ signedIn: () => false }, { signedIn: () => true, online: () => false }];
    expect(await Promise.all(states.map(async (s) => (await new BuiltinEngine({ fetch: c.fetch, ...s }).availability() as { reason: string }).reason))).toEqual(['signed-out', 'offline']);
    expect(c.calls).toHaveLength(0);
  });
  it('knows its own limit from everyone’s, and refuses text that is too long before sending it', async () => {
    const c = caller(() => json({ error: 'allowance_used', resetsAt: 9, everyone: true }, 429));
    const engine = new BuiltinEngine({ fetch: c.fetch, signedIn: () => true, online: () => true });
    expect(await engine.availability()).toEqual({ ok: false, reason: 'allowance-used', resetsAt: 9, everyone: true });
    await expect(engine.generate(ask)).rejects.toMatchObject({ problem: 'allowance-used', resetsAt: 9 });
    const before = c.calls.length;
    await expect(engine.generate({ task: 'summary', schema: textSchema, input: { request: '', passages: [{ itemId: 'x', page: 1, text: 'word '.repeat(9000) }] } })).rejects.toMatchObject({ problem: 'too-long' });
    expect(c.calls).toHaveLength(before);
  });
});
