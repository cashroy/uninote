import type { Database, ItemKind, RecordingMark } from '@uninote/core';

/**
 * A recording that is being made, kept on this device a few seconds at a time. Each piece and the description of the
 * recording are saved together, so whatever happens to the tab or the device, what is here fits together and can be
 * turned into a recording later. Nothing is removed until the finished file is safely stored.
 */
export interface Session {
  /** The recording will get this id, and its item the other, so notes can be tied to them from the start. */
  id: string;
  itemId: string;
  paperId: string;
  week: number | null;
  title: string;
  /** Missing on one that an older version began: a lecture. */
  kind?: ItemKind;
  startedAt: number;
  /** A new one starts each time recording had to start again, for example after a phone call or a crash. */
  segments: Segment[];
  marks: SessionMark[];
}
export interface Segment {
  mime: string;
  pieces: number;
  bytes: number;
  seconds: number;
}
/** Tied to its segment, because where a segment lands in the whole is only known for certain at the end. */
export interface SessionMark {
  segment: number;
  seconds: number;
  label: string;
}

const SESSIONS = 'recordings';
const PIECES = 'recording-pieces';
const pieceKey = (id: string, segment: number, piece: number) => `${id}/${segment}/${piece}`;
export const secondsOf = (s: Pick<Session, 'segments'>) => s.segments.reduce((n, x) => n + x.seconds, 0);
export const bytesOf = (s: Pick<Session, 'segments'>) => s.segments.reduce((n, x) => n + x.bytes, 0);
/** Marks as seconds from the start of the whole. */
export const placeMarks = (s: Pick<Session, 'marks' | 'segments'>, offsets: readonly number[]): RecordingMark[] =>
  s.marks.map((m) => ({ at: Math.round(((offsets[m.segment] ?? 0) + m.seconds) * 10) / 10, label: m.label })).sort((a, b) => a.at - b.at);
/** Where each segment starts, as far as the clock can tell. */
export const offsetsOf = (s: Pick<Session, 'segments'>) => s.segments.map((_, i) => secondsOf({ segments: s.segments.slice(0, i) }));

export class SessionStore {
  private readonly db: Database;
  constructor(db: Database) {
    this.db = db;
  }

  save = (session: Session) => this.db.local.set(SESSIONS, session.id, session);

  /** The description must already count these pieces. */
  addPieces(session: Session, pieces: readonly { segment: number; piece: number; bytes: ArrayBuffer }[]) {
    return this.db.local.setMany([
      ...pieces.map((p) => [PIECES, pieceKey(session.id, p.segment, p.piece), p.bytes] as const),
      [SESSIONS, session.id, session],
    ]);
  }

  /** Oldest first. */
  async list(): Promise<Session[]> {
    return (await this.db.local.entries<Session>(SESSIONS)).map(([, s]) => s).sort((a, b) => a.startedAt - b.startedAt);
  }
  get = (id: string) => this.db.local.get<Session>(SESSIONS, id);

  /** The sound, one blob for each segment. Read a few pieces at a time, so browsers can keep the rest on disk. */
  async read(session: Session): Promise<Blob[]> {
    const out: Blob[] = [];
    for (const [segment, { mime, pieces }] of session.segments.entries()) {
      const parts: Blob[] = [];
      for (let from = 0; from < pieces; from += 100) {
        const keys = Array.from({ length: Math.min(100, pieces - from) }, (_, i) => pieceKey(session.id, segment, from + i));
        const bytes = await this.db.local.getMany<ArrayBuffer>(PIECES, keys);
        const missing = bytes.findIndex((b) => !b);
        parts.push(new Blob((missing < 0 ? bytes : bytes.slice(0, missing)) as ArrayBuffer[]));
        if (missing >= 0) break;
      }
      const blob = new Blob(parts, { type: mime });
      out.push(blob);
    }
    return out;
  }

  async remove(session: Session): Promise<void> {
    const keys = session.segments.flatMap((s, segment) => Array.from({ length: s.pieces }, (_, piece) => pieceKey(session.id, segment, piece)));
    for (let from = 0; from < keys.length; from += 500) await this.db.local.setMany(keys.slice(from, from + 500).map((k) => [PIECES, k, undefined] as const));
    await this.db.local.remove(SESSIONS, session.id);
  }
}
