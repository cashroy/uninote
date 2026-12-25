import { describe, expect, it, vi } from 'vitest';
import { askClaude, readAsk, testClaudeKey } from '../src/claude';

const KEY = 'sk-ant-made-up-key-for-tests';
const ask = { model: 'claude-opus-5-6', system: 'Be brief', user: 'What is osmosis?', maxOutput: 1000 };
const events = (stop: string, text: string) => [
  { type: 'message_start', message: { id: 'm', type: 'message', role: 'assistant', model: ask.model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } } },
  { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } }, { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } }, { type: 'content_block_stop', index: 0 },
  { type: 'message_delta', delta: { stop_reason: stop, stop_sequence: null }, usage: { output_tokens: 5 } }, { type: 'message_stop' },
].map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join('');
const server = (make: () => Response) => vi.fn(async (_to: string | URL | Request, _init?: RequestInit) => make());
const stream = (stop = 'end_turn', text = 'Water moves.') => new Response(events(stop, text), { headers: { 'content-type': 'text/event-stream' } });
const problem = (status: number, type: string, message = 'secret words') => Response.json({ type: 'error', error: { type, message } }, { status, headers: { 'x-should-retry': 'false' } });
const go = (send: ReturnType<typeof server>, more = {}) => askClaude(KEY, { ...ask, ...more }, send as unknown as typeof fetch, new AbortController().signal);

describe('asking Claude', () => {
  it('sends the question to Anthropic with the key, and nothing it was not told to', async () => {
    const send = server(() => stream());
    const reply = await go(send, { jsonSchema: { type: 'object' }, images: [{ type: 'image/png', data: 'AAAA' }] });
    expect(reply).toEqual({ status: 200, body: JSON.stringify({ text: 'Water moves.', stop: 'end_turn' }) });
    const [to, init] = send.mock.calls[0]!;
    expect(String(to)).toMatch(/^https:\/\/api\.anthropic\.com\/v1\/messages/);
    expect(Object.fromEntries(new Headers(init!.headers))).toMatchObject({ authorization: `Bearer ${KEY}` });
    const body = JSON.parse(String(init!.body)) as Record<string, unknown>;
    expect(body).toMatchObject({ model: ask.model, fallbacks: 'default', output_config: { effort: 'medium', format: { type: 'json_schema' } }, messages: [{ content: [{ type: 'image' }, { type: 'text', text: ask.user }] }] });
    expect(body).not.toHaveProperty('temperature');
  });
  it('asks Haiku without a stand-in, which it does not have', async () => {
    const send = server(() => stream());
    await go(send, { model: 'claude-haiku-5-5' });
    expect(JSON.parse(String(send.mock.calls[0]![1]!.body))).not.toHaveProperty('fallbacks');
  });
  it('passes on why it stopped', async () => expect(JSON.parse((await go(server(() => stream('refusal', '')))).body)).toEqual({ text: '', stop: 'refusal' }));
  it.each([[401, 'authentication_error', 'authentication_error'], [529, 'overloaded_error', 'overloaded_error'], [429, 'rate_limit_error', 'rate_limit_error']])('says what is wrong for %i, but not Anthropic’s whole message', async (status, type, said) => {
    expect(await go(server(() => problem(status, type)))).toEqual({ status, body: JSON.stringify({ error: said }) });
  });
  it('knows an account without credit', async () => {
    expect(JSON.parse((await go(server(() => problem(400, 'invalid_request_error', 'Your credit balance is too low')))).body)).toEqual({ error: 'billing_error' });
  });
  it('tests a key without sending anything of the student’s', async () => {
    const send = server(() => Response.json({ data: [], has_more: false, first_id: null, last_id: null }));
    expect((await testClaudeKey(KEY, send as unknown as typeof fetch)).status).toBe(200);
    expect(String(send.mock.calls[0]![0])).toMatch(/\/v1\/models/);
    expect((await testClaudeKey(KEY, server(() => problem(401, 'authentication_error')) as unknown as typeof fetch)).status).toBe(401);
  });
  it.each([null, {}, { ...ask, model: 'claude-other' }, { ...ask, model: 'toString' }, { ...ask, maxOutput: 1e9 }, { ...ask, user: '' }, { ...ask, images: [{ type: 'text/html', data: 'x' }] }])('refuses %j', (odd) => expect(readAsk(odd)).toBeNull());
});
