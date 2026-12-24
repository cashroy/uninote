/**
 * A simple allowance kept in memory. Each copy of the Worker has its own, so it slows a flood down rather than
 * counting exactly. The `ICS_LIMIT` binding does it across a whole location when it is set.
 */
export class Allowance {
  private readonly used = new Map<string, number>();
  private total = 0;
  private since = 0;
  private readonly rules: { each: number; all: number; seconds: number };
  private readonly now: () => number;

  constructor(rules: { each: number; all: number; seconds: number }, now: () => number = Date.now) {
    this.rules = rules;
    this.now = now;
  }

  take(who: string): boolean {
    const now = this.now();
    if (now - this.since >= this.rules.seconds * 1000 || now < this.since) {
      this.used.clear();
      this.total = 0;
      this.since = now;
    }
    const used = this.used.get(who) ?? 0;
    // `all` also bounds how many people are remembered.
    if (used >= this.rules.each || this.total >= this.rules.all) return false;
    this.used.set(who, used + 1);
    this.total++;
    return true;
  }
}
