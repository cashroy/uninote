import type { Database } from '@uninote/core';
import type { EraseMode, Style } from '@uninote/ink';
import { createContext, createElement, type ReactNode, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { useDb } from '../../data';
import type { PaperChoice } from './notebooks';

export type BarSide = 'top' | 'bottom' | 'left' | 'right';

/** How this student likes to write. Kept on this device only, because an iPad and a laptop want different things. */
export interface Prefs {
  bar: BarSide;
  leftHanded: boolean;
  fingerDraws: boolean;
  hold: boolean;
  scratch: boolean;
  ahead: boolean;
  pens: [Style, Style, Style];
  marker: Style;
  eraser: { mode: EraseMode; size: number };
  tape: { colour: string; width: number };
  text: { size: number; colour: string };
  paper: PaperChoice & { layout: 'pages' | 'endless' };
  /** Whether the tip about drawing with a finger has been shown. */
  fingerTip: boolean;
  /** Read new handwriting without being asked, which uses the day's AI. */
  autoRead: boolean;
}

/** Nothing smaller than an iPad works with an Apple Pencil, so there a finger is the only pen. */
const noPencil = () => matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 700;

export const defaultPrefs = (): Prefs => ({
  bar: 'top', leftHanded: false, fingerDraws: noPencil(), hold: true, scratch: true, ahead: false,
  pens: [
    { tool: 'pen', colour: '#0b0b0b', width: 1.4 },
    { tool: 'pen', colour: '#1f5fbf', width: 1.4 },
    { tool: 'pencil', colour: '#d3221c', width: 1.6 },
  ],
  marker: { tool: 'highlighter', colour: '#ffe14d', width: 14 },
  eraser: { mode: 'stroke', size: 22 },
  tape: { colour: '#e3b341', width: 22 },
  text: { size: 16, colour: '#0b0b0b' },
  paper: { template: 'ruled', colour: 'white', landscape: false, layout: 'pages' },
  fingerTip: false, autoRead: false,
});

export async function readPrefs(db: Database): Promise<Prefs> {
  return { ...defaultPrefs(), ...(await db.local.get<Partial<Prefs>>('ink', 'prefs').catch(() => undefined)) };
}

export type SetPrefs = (patch: Partial<Prefs>) => void;

/** Undefined until read. */
export function useStoredPrefs(): [Prefs | undefined, SetPrefs] {
  const db = useDb();
  const [prefs, setPrefs] = useState<Prefs>();
  useEffect(() => void readPrefs(db).then(setPrefs), [db]);
  const set = useCallback<SetPrefs>((patch) => {
    setPrefs((was) => {
      const next = { ...(was ?? defaultPrefs()), ...patch };
      void db.local.set('ink', 'prefs', next).catch((e) => console.warn('Writing settings could not be kept.', e));
      return next;
    });
  }, [db]);
  return [prefs, set];
}

/** What has been chosen for writing, for everything inside. Waits until it is read. */
export function WithPrefs({ children }: { children: ReactNode }) {
  const [prefs, setPrefs] = useStoredPrefs();
  const value = useMemo(() => (prefs ? ([prefs, setPrefs] as [Prefs, SetPrefs]) : null), [prefs, setPrefs]);
  return value && createElement(PrefsContext.Provider, { value }, children);
}

export const PrefsContext = createContext<[Prefs, SetPrefs] | null>(null);
export function usePrefs(): [Prefs, SetPrefs] {
  const value = useContext(PrefsContext);
  if (!value) throw new Error('usePrefs needs a PrefsContext above it');
  return value;
}
