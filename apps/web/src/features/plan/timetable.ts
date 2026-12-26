import { addDays, type ClassRecord, type DateString, instantOf, type Term, termMoment, weekday } from '@uninote/core';

type TermShape = Pick<Term, 'id' | 'startDate' | 'weekCount' | 'breaks'>;
type ClassShape = Pick<ClassRecord, 'weekday' | 'startTime' | 'endTime' | 'weeks' | 'termId'>;

/**
 * Whether a class is on that day. Classes stop in breaks and outside their term. With no term set we cannot
 * know, so it is on every week.
 */
export function isOn(slot: ClassShape, date: DateString, terms: readonly TermShape[], current: TermShape | null): boolean {
  if (slot.weekday !== weekday(date)) return false;
  const term = terms.find((t) => t.id === slot.termId) ?? current;
  if (!term) return true;
  const { week } = termMoment(term, date);
  return week !== null && (!slot.weeks || slot.weeks.includes(week));
}

export const classesOn = <C extends ClassShape>(classes: readonly C[], date: DateString, terms: readonly TermShape[], current: TermShape | null): C[] =>
  classes.filter((c) => isOn(c, date, terms, current)).sort((a, b) => (a.startTime < b.startTime ? -1 : a.startTime > b.startTime ? 1 : a.endTime < b.endTime ? -1 : 1));

export interface Coming<C> {
  slot: C;
  date: DateString;
  startsAt: number;
  endsAt: number;
}

/** The class that is on now or comes next, within the days given. */
export function nextClass<C extends ClassShape>(
  classes: readonly C[], now: number, today: DateString, zone: string, terms: readonly TermShape[], current: TermShape | null, days = 14,
): Coming<C> | null {
  for (let i = 0; i <= days; i++) {
    const date = addDays(today, i);
    for (const slot of classesOn(classes, date, terms, current)) {
      const endsAt = instantOf(date, slot.endTime, zone);
      if (endsAt > now) return { slot, date, startsAt: instantOf(date, slot.startTime, zone), endsAt };
    }
  }
  return null;
}

/** `1-6, 8` to a list of weeks. Null when it cannot be read. An empty text means every week. */
export function parseWeeks(text: string): number[] | 'every' | null {
  if (!text.trim()) return 'every';
  const weeks = new Set<number>();
  for (const part of text.replace(/\s*[-–]\s*/g, '-').split(/[,;\s]+/).filter(Boolean)) {
    const match = /^(\d{1,2})(?:-(\d{1,2}))?$/.exec(part);
    if (!match) return null;
    const [from, to] = [Number(match[1]), Number(match[2] ?? match[1])];
    if (from < 1 || to < from || to > 60) return null;
    for (let w = from; w <= to; w++) weeks.add(w);
  }
  return weeks.size ? [...weeks].sort((a, b) => a - b) : null;
}

export function formatWeeks(weeks: readonly number[] | null): string {
  if (!weeks) return '';
  const out: string[] = [];
  for (let i = 0; i < weeks.length; i++) {
    const from = weeks[i]!;
    while (weeks[i + 1] === weeks[i]! + 1) i++;
    out.push(weeks[i] === from ? String(from) : `${from}-${weeks[i]}`);
  }
  return out.join(', ');
}

/** Puts things that overlap side by side. Each gets its column, and how many columns share that time. */
export function lanes<T extends { start: number; end: number }>(items: readonly T[]): (T & { lane: number; of: number })[] {
  const sorted = [...items].sort((a, b) => a.start - b.start || b.end - a.end);
  const out: (T & { lane: number; of: number })[] = [];
  let group: (T & { lane: number; of: number })[] = [];
  let until = -Infinity;
  const close = () => {
    const of = Math.max(0, ...group.map((g) => g.lane + 1));
    for (const g of group) g.of = of;
    out.push(...group);
    group = [];
  };
  for (const item of sorted) {
    if (item.start >= until) close();
    const busy = new Set(group.filter((g) => g.end > item.start).map((g) => g.lane));
    let lane = 0;
    while (busy.has(lane)) lane++;
    group.push({ ...item, lane, of: 1 });
    until = Math.max(until, item.end);
  }
  close();
  return out;
}
