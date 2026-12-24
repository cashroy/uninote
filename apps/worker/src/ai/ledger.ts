/**
 * Counts what the built-in AI uses each day, for each person and for everyone together.
 *
 * The free 10,000 neurons a day belong to all students, and going past them must never cost money. So the
 * most a request could cost is taken off first, and the difference is given back when it is done. Every
 * step runs in one Durable Object, which does one thing at a time, so requests that arrive together cannot
 * both use the same last bit.
 *
 * Amounts are thousandths of a neuron, as whole numbers.
 */
export interface Sql {
  exec(query: string, ...values: (string | number)[]): Iterable<Record<string, unknown>>;
}

export interface Limits {
  person: number;
  total: number;
  /** Requests one person can have running at once. */
  running: number;
}

export interface Hold {
  id: string;
  /** A name for the person that changes every day and cannot be turned back into an account. */
  person: string;
  /** What it will probably cost, for the person's share. */
  likely: number;
  /** The most it could cost, for the hard stop. */
  most: number;
}

export interface Left {
  left: number;
  limit: number;
  resetsAt: number;
}

export type Held = { ok: true } & Left | ({ ok: false; reason: 'person' | 'everyone' | 'running' } & Left);

/** A request that never came back stops blocking the next one after this long. What was held stays spent. */
const GIVEN_UP = 3 * 60_000;
const EVERYONE = '';
const DAY = 86_400_000;

export class Ledger {
  private readonly sql: Sql;
  private readonly now: () => number;
  constructor(sql: Sql, now: () => number = Date.now) {
    this.sql = sql;
    this.now = now;
    sql.exec('CREATE TABLE IF NOT EXISTS spent (day INTEGER, person TEXT, amount INTEGER NOT NULL, PRIMARY KEY (day, person))');
    sql.exec('CREATE TABLE IF NOT EXISTS held (id TEXT PRIMARY KEY, day INTEGER, person TEXT, at INTEGER, likely INTEGER, most INTEGER)');
  }

  /** Cloudflare starts a new day at midnight UTC. */
  private get day() {
    return Math.floor(this.now() / DAY);
  }
  private spent(day: number, person: string): number {
    for (const row of this.sql.exec('SELECT amount FROM spent WHERE day = ? AND person = ?', day, person)) return Number(row.amount);
    return 0;
  }
  private add(day: number, person: string, amount: number) {
    this.sql.exec(
      'INSERT INTO spent (day, person, amount) VALUES (?, ?, MAX(0, ?)) ON CONFLICT (day, person) DO UPDATE SET amount = MAX(0, amount + ?)', day, person, amount, amount,
    );
  }
  private view(person: string, { person: limit, total }: Limits): Left {
    const { day } = this;
    const left = Math.max(0, Math.min(limit - this.spent(day, person), total - this.spent(day, EVERYONE)));
    return { left, limit, resetsAt: (day + 1) * DAY };
  }

  look(person: string, limits: Limits): Left & { everyone: boolean } {
    return { ...this.view(person, limits), everyone: this.spent(this.day, EVERYONE) >= limits.total };
  }

  hold({ id, person, likely, most }: Hold, limits: Limits): Held {
    const { day } = this;
    const before = this.view(person, limits);
    // Nothing about yesterday is needed, so nothing is kept.
    this.sql.exec('DELETE FROM spent WHERE day < ?', day - 1);
    this.sql.exec('DELETE FROM held WHERE day < ?', day - 1);
    if (this.spent(day, EVERYONE) + most > limits.total) return { ok: false, reason: 'everyone', ...before };
    if (this.spent(day, person) + likely > limits.person) return { ok: false, reason: 'person', ...before };
    const running = [...this.sql.exec('SELECT id FROM held WHERE person = ? AND at > ?', person, this.now() - GIVEN_UP)].length;
    if (running >= limits.running) return { ok: false, reason: 'running', ...before };
    this.sql.exec('INSERT INTO held (id, day, person, at, likely, most) VALUES (?, ?, ?, ?, ?, ?)', id, day, person, this.now(), likely, most);
    this.add(day, person, likely);
    this.add(day, EVERYONE, most);
    return { ok: true, ...this.view(person, limits) };
  }

  /** `cost` is what it really cost, 0 when nothing ran, or null when nobody can tell: then the most stands. */
  settle(id: string, person: string, cost: number | null, limits: Limits): Left {
    for (const row of [...this.sql.exec('SELECT day, person, likely, most FROM held WHERE id = ?', id)]) {
      this.sql.exec('DELETE FROM held WHERE id = ?', id);
      const [day, likely, most] = [Number(row.day), Number(row.likely), Number(row.most)];
      this.add(day, String(row.person), (cost ?? likely) - likely);
      this.add(day, EVERYONE, (cost ?? most) - most);
    }
    return this.view(person, limits);
  }

  /** Cloudflare says the day's free amount is gone. Adds so much that giving back held amounts cannot open it again. */
  close(limits: Limits) {
    this.add(this.day, EVERYONE, 2 * limits.total);
  }
}
