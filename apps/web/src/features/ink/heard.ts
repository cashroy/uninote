import type { InkHeard, InkPage, Reader, Recording } from '@uninote/core';
import type { Board, ElementId, Moment } from '@uninote/ink';
import { locate } from '../recorder/moments';

/** Starts this much earlier than the pen came down, because people write after they hear. */
export const LEAD = 2;

export interface Stretch extends InkHeard {
  pageId: string;
}

/** Everything in these pages that was written while something recorded, by when. */
export async function stretchesOf(db: Reader, pages: readonly Pick<InkPage, 'id'>[]): Promise<Stretch[]> {
  const out: Stretch[] = [];
  for (const { id } of pages) for (const c of await db.inkChunks.list({ where: { pageId: id } })) for (const h of c.heard ?? []) out.push({ ...h, pageId: id });
  return out.sort((a, b) => a.from - b.from);
}

export interface Heard {
  /** Recordings that are here, by when they were made. */
  recordings: Recording[];
  /** Ids that ink points at and nothing is known about. */
  missing: string[];
  stretches: Stretch[];
}
/** What these pages can be played with. */
export async function heardOn(db: Reader, pages: readonly Pick<InkPage, 'id'>[]): Promise<Heard> {
  const stretches = await stretchesOf(db, pages);
  const all = new Map((await db.recordings.list()).map((r) => [r.id, r]));
  const found = new Map<string, Recording>();
  const missing = new Set<string>();
  for (const s of stretches) {
    const at = locate(s, (id) => all.get(id));
    if (at) found.set(at.recording.id, at.recording);
    else missing.add(s.recordingId);
  }
  return { recordings: [...found.values()].sort((a, b) => a.recordedAt - b.recordedAt), missing: [...missing], stretches };
}

/** Where a moment is in this recording, or null when it belongs to another. */
export function secondsIn(recording: Recording, moment: Moment): number | null {
  const [base, part] = [moment.recordingId, `${moment.recordingId}-${moment.segment}`];
  if (recording.id !== base && recording.id !== part) return null;
  return locate(moment, (id) => (id === recording.id ? recording : undefined))?.at ?? null;
}

/** What was written in this recording after `seconds`, on the pages in memory. */
export function laterThan(board: Board, recording: Recording, seconds: number): Set<ElementId> {
  const later = new Set<ElementId>();
  for (const [, doc] of board.open()) {
    if (!doc.recordings().length) continue;
    for (const e of doc.all()) {
      const moment = doc.heardAt(e.at);
      const at = moment && secondsIn(recording, moment);
      if (at !== null && at > seconds) later.add(e.id);
    }
  }
  return later;
}

/** The page that was being written on at this second. */
export function pageAt(stretches: readonly Stretch[], recording: Recording, seconds: number): string | null {
  let best: { at: number; page: string } | null = null;
  for (const s of stretches) {
    const at = secondsIn(recording, s);
    if (at !== null && at <= seconds + 0.5 && (!best || at >= best.at)) best = { at, page: s.pageId };
  }
  return best?.page ?? null;
}
