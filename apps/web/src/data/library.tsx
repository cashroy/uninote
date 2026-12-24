import {
  currentTerm, type Database, type DateString, type FileStore, formatDate, formatRelativeDate, listPapers, localDate, type Paper,
  PAPER_WORDS, readSettings, type Settings, type Term, termMoment,
} from '@uninote/core';
import { createContext, type ReactNode, useContext, useEffect, useMemo, useState } from 'react';
import { DatabaseContext, useLive } from './live';

interface Library {
  /** Papers in the row, in order. Archived ones are left out. */
  papers: Paper[];
  terms: Term[];
  /** The term the student is in now, if they have told us when it started. */
  term: Term | null;
  settings: Settings;
  today: DateString;
}

const LibraryContext = createContext<Library | null>(null);
const FilesContext = createContext<FileStore | null>(null);

/** What nearly every screen needs, loaded once and kept up to date. */
export function useLibrary(): Library {
  const library = useContext(LibraryContext);
  if (!library) throw new Error('useLibrary needs a LibraryProvider above it');
  return library;
}

/** File contents. `files.add(blob, name)` to keep one, `files.read(record)` to get it back. */
export function useFiles(): FileStore {
  const files = useContext(FilesContext);
  if (!files) throw new Error('useFiles needs a LibraryProvider above it');
  return files;
}

/** Today's date, which changes at midnight and when the device wakes. */
function useToday(): DateString {
  const [today, setToday] = useState(() => localDate());
  useEffect(() => {
    const check = () => setToday(localDate());
    const timer = setInterval(check, 60_000);
    document.addEventListener('visibilitychange', check);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', check);
    };
  }, []);
  return today;
}

export function LibraryProvider({ db, files, children }: { db: Database; files: FileStore; children: ReactNode }) {
  return (
    <DatabaseContext.Provider value={db}>
      <FilesContext.Provider value={files}>
        <LoadLibrary>{children}</LoadLibrary>
      </FilesContext.Provider>
    </DatabaseContext.Provider>
  );
}

function LoadLibrary({ children }: { children: ReactNode }) {
  const today = useToday();
  const papers = useLive(listPapers, []);
  const terms = useLive((db) => db.terms.list(), []);
  const settings = useLive(readSettings, []);
  const library = useMemo(
    () => papers && terms && settings && { papers, terms, settings, today, term: currentTerm(terms, today) },
    [papers, terms, settings, today],
  );
  return library ? <LibraryContext.Provider value={library}>{children}</LibraryContext.Provider> : null;
}

const capital = (s: string) => s[0]!.toUpperCase() + s.slice(1);

/** The student's word for a paper: `{ one: 'module', many: 'modules', One: 'Module', Many: 'Modules' }`. */
export function useWords() {
  const { one, many } = PAPER_WORDS[useLibrary().settings.paperWord];
  return { one, many, One: capital(one), Many: capital(many) };
}

/** Dates written the way the student chose. */
export function useDates() {
  const { settings, today } = useLibrary();
  const style = { format: settings.dateFormat };
  return {
    today,
    /** `Fri 5 Mar` */
    date: (d: DateString, options?: { weekday?: boolean; year?: boolean }) => formatDate(d, style, options),
    /** `Tomorrow`, `Friday`, or the date when it is further away. */
    relative: (d: DateString) => formatRelativeDate(d, today, style),
  };
}

/** The teaching week a paper is in now, or null when it has no term or the term is not running. */
export function useCurrentWeek(paper: Pick<Paper, 'termId'>): number | null {
  const { terms, term, today } = useLibrary();
  const own = terms.find((t) => t.id === paper.termId) ?? term;
  return own ? termMoment(own, today).week : null;
}
