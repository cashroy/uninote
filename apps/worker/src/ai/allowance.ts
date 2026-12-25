import { type Hold, Ledger, type Limits, type Sql } from './ledger';

export type Ask =
  | { do: 'look'; person: string; limits: Limits }
  | { do: 'hold'; hold: Hold; limits: Limits }
  | { do: 'settle'; id: string; person: string; cost: number | null; limits: Limits; close?: boolean };

/** The Durable Object that keeps a count for each day: one for the built-in AI, and one for links that are shared. See ledger.ts. */
export class AiAllowance {
  private readonly ledger: Ledger;
  constructor(state: { storage: { sql: Sql } }) {
    this.ledger = new Ledger(state.storage.sql);
  }

  async fetch(request: Request): Promise<Response> {
    const ask = (await request.json()) as Ask;
    // Nothing below waits for anything, so each request is finished before the next one starts.
    if (ask.do === 'look') return Response.json(this.ledger.look(ask.person, ask.limits));
    if (ask.do === 'hold') return Response.json(this.ledger.hold(ask.hold, ask.limits));
    if (ask.close) this.ledger.close(ask.limits);
    return Response.json(this.ledger.settle(ask.id, ask.person, ask.cost, ask.limits));
  }
}

/** Asks one of the counts. `name` says which. */
export async function countIn<R>(all: DurableObjectNamespace, name: 'allowance' | 'sharing', ask: Ask): Promise<R> {
  const response = await all.get(all.idFromName(name)).fetch('https://allowance/', { method: 'POST', body: JSON.stringify(ask) });
  if (!response.ok) throw new Error('The allowance could not be counted');
  return (await response.json()) as R;
}

/** Different every day and for each count, so that a count says nothing about a person over time. */
export async function dailyName(account: string, secret: string, what: string): Promise<string> {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const signed = await crypto.subtle.sign('HMAC', key, encoder.encode(`${what}|${new Date().toISOString().slice(0, 10)}|${account}`));
  return [...new Uint8Array(signed).subarray(0, 16)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
