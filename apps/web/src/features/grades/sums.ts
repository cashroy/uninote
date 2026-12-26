import type { Assessment, GradeBand } from '@uninote/core';

type Marked = Pick<Assessment, 'id' | 'weight' | 'score' | 'outOf'>;

/** Guards against 0.1 + 0.2. Smaller than any mark that matters. */
const TINY = 1e-9;

export interface Standing {
  /** All weights added up. */
  listed: number;
  /** Weights that have a mark, or a guess. */
  marked: number;
  /** Points of the final mark already won. */
  earned: number;
  /** The average over what has a mark, in percent. Null when nothing has. */
  average: number | null;
  /** Percent of the final mark still open, whether listed or not. */
  open: number;
  /** Percent of the final mark that is not in the list. */
  unlisted: number;
  /** The final mark if everything left gets 0, and if everything left gets full marks. Null when weights pass 100%. */
  lowest: number | null;
  highest: number | null;
}

/** Percent for one piece of work, or null without a mark. `guesses` stand in for marks not given yet. */
function percent(a: Marked, guesses: ReadonlyMap<string, number>): number | null {
  if (a.score !== null) return a.outOf > 0 ? (a.score / a.outOf) * 100 : null;
  return guesses.get(a.id) ?? null;
}

export function standing(assessments: readonly Marked[], guesses: ReadonlyMap<string, number> = new Map()): Standing {
  let [listed, marked, earned] = [0, 0, 0];
  for (const a of assessments) {
    if (!(a.weight > 0)) continue;
    listed += a.weight;
    const got = percent(a, guesses);
    if (got === null) continue;
    marked += a.weight;
    earned += (a.weight * got) / 100;
  }
  const over = listed > 100 + TINY;
  const open = Math.max(0, 100 - marked);
  return {
    listed, marked, earned, open,
    average: marked > 0 ? (earned / marked) * 100 : null,
    unlisted: Math.max(0, 100 - listed) < TINY ? 0 : Math.max(0, 100 - listed),
    lowest: over ? null : earned,
    highest: over ? null : earned + open,
  };
}

export type Need =
  /** Already there, even with nothing more. */
  | { state: 'reached' }
  /** The average needed over everything still open, in percent. */
  | { state: 'possible'; average: number }
  /** Not possible any more. `best` is the most the final mark can be. */
  | { state: 'out-of-reach'; best: number }
  /** Everything has a mark and the target was missed. */
  | { state: 'missed'; final: number }
  /** The weights add up to more than 100%, so any answer would be wrong. */
  | { state: 'unknown' };

/** What it takes to finish on `target` percent. */
export function needed(target: number, now: Standing): Need {
  if (now.highest === null) return { state: 'unknown' };
  if (now.earned >= target - TINY) return { state: 'reached' };
  if (now.open < TINY) return { state: 'missed', final: now.earned };
  const average = ((target - now.earned) / now.open) * 100;
  return average > 100 + 1e-7 ? { state: 'out-of-reach', best: now.highest } : { state: 'possible', average: Math.min(100, average) };
}

/** One decimal at most. A mark never rounds up past a boundary, and what is needed never rounds down below it. */
export const showMark = (value: number) => `${trim(Math.floor(value * 10 + 1e-6) / 10)}%`;
export const showNeed = (value: number) => `${trim(Math.ceil(value * 10 - 1e-6) / 10)}%`;
const trim = (n: number) => String(Number(n.toFixed(1)));

/** The letter for a final mark, or null when there is no scale or the mark is below all of it. */
export function letterFor(mark: number, scale: readonly GradeBand[]): string | null {
  return [...scale].sort((a, b) => b.min - a.min).find((b) => mark >= b.min - TINY)?.letter ?? null;
}

/** What is wrong with a scale the student wrote, or null when it is fine. */
export function scaleProblem(scale: readonly GradeBand[]): string | null {
  if (scale.some((b) => !b.letter.trim())) return 'Every row needs a grade.';
  if (scale.some((b) => !Number.isFinite(b.min) || b.min < 0 || b.min > 100)) return 'Use numbers from 0 to 100.';
  if (new Set(scale.map((b) => b.min)).size < scale.length) return 'Two grades start at the same mark.';
  if (new Set(scale.map((b) => b.letter.trim().toLowerCase())).size < scale.length) return 'The same grade is there twice.';
  return null;
}

const bands = (text: string): GradeBand[] => text.split(', ').map((pair) => {
  const at = pair.lastIndexOf(' ');
  return { letter: pair.slice(0, at), min: Number(pair.slice(at + 1)) };
});

/** Starting points only. Universities differ, and so do some papers, so every one can be edited. */
export const SCALES: { id: string; label: string; bands: GradeBand[] }[] = [
  { id: 'nz', label: 'A+ to E, common in New Zealand', bands: bands('A+ 90, A 85, A- 80, B+ 75, B 70, B- 65, C+ 60, C 55, C- 50, D 40, E 0') },
  { id: 'au', label: 'HD to F, common in Australia', bands: bands('HD 85, D 75, C 65, P 50, F 0') },
  { id: 'uk', label: 'First to Fail, common in the UK', bands: bands('First 70, 2:1 60, 2:2 50, Third 40, Fail 0') },
  { id: 'us', label: 'A to F, common in the US', bands: bands('A 93, A- 90, B+ 87, B 83, B- 80, C+ 77, C 73, C- 70, D 60, F 0') },
];
