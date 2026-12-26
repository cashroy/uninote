// Stands in for Cloudflare's Durable Object in Node, with the same SQL underneath. For tests and `dev:sync`.
import { DatabaseSync } from 'node:sqlite';

export function pretendAllowance(AiAllowance) {
  const db = new DatabaseSync(':memory:');
  const sql = {
    exec(query, ...values) {
      const statement = db.prepare(query);
      return /^\s*select/i.test(query) ? statement.all(...values) : (statement.run(...values), []);
    },
  };
  const object = new AiAllowance({ storage: { sql } });
  return { idFromName: (name) => name, get: () => ({ fetch: (address, init) => object.fetch(new Request(address, init)) }) };
}
