import { type Hold, Ledger, type Limits, type Sql } from './ledger';

export type Ask =
  | { do: 'look'; person: string; limits: Limits }
  | { do: 'hold'; hold: Hold; limits: Limits }
  | { do: 'settle'; id: string; person: string; cost: number | null; limits: Limits; close?: boolean };

/** The one Durable Object that keeps the count. See ledger.ts. */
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
