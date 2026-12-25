import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useDb } from '../../data';

export const SPEEDS = [0.75, 1, 1.25, 1.5, 1.75, 2, 2.5];

export interface Player {
  /** Give this to the audio or video element. */
  attach: (element: HTMLMediaElement | null) => void;
  ready: boolean;
  broken: boolean;
  playing: boolean;
  time: number;
  total: number;
  speed: number;
  toggle: () => void;
  /** Works before the sound has loaded too, and then starts there. */
  seek: (seconds: number) => void;
  skip: (seconds: number) => void;
  setSpeed: (speed: number) => void;
}

/** Plays a long recording. It opens where it was left, at the speed used last. */
export function usePlayer({ id, title, artist, seconds }: { id: string; title: string; artist: string; seconds: number }): Player {
  const db = useDb();
  const el = useRef<HTMLMediaElement | null>(null);
  const [element, setElement] = useState<HTMLMediaElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [ready, setReady] = useState(false);
  const [broken, setBroken] = useState(false);
  const [measured, setMeasured] = useState(0);
  const [speed, choose] = useState(1);
  const wanted = useRef<number | null>(null);
  const moved = useRef(false);
  const total = measured || seconds;

  const attach = useCallback((element: HTMLMediaElement | null) => {
    el.current = element;
    setElement(element);
  }, []);
  const seek = useCallback((to: number) => {
    const at = Math.min(Math.max(0, to), Math.max(0, total - 0.1));
    moved.current = true;
    setTime(at);
    if (el.current && el.current.readyState >= 1) el.current.currentTime = at;
    else wanted.current = at;
  }, [total]);

  useEffect(() => {
    void Promise.all([db.local.get<number>('recorder', 'speed'), db.local.get<number>('listened', id)]).then(([s, at]) => {
      if (s) choose(s);
      if (at && !moved.current) seek(at);
    });
    // Only when it opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [db, id]);

  useEffect(() => {
    if (!element) {
      setReady(false);
      return;
    }
    let kept = 0;
    const keep = (at: number) => void db.local.set('listened', id, element.duration - at < 5 ? 0 : at).catch(() => undefined);
    const on: Record<string, () => void> = {
      loadedmetadata: () => {
        setReady(true);
        if (Number.isFinite(element.duration)) setMeasured(element.duration);
        if (wanted.current !== null) element.currentTime = wanted.current;
        wanted.current = null;
      },
      timeupdate: () => {
        if (wanted.current !== null) return;
        setTime(element.currentTime);
        if (Math.abs(element.currentTime - kept) > 5) keep((kept = element.currentTime));
      },
      play: () => setPlaying(true),
      pause: () => {
        setPlaying(false);
        keep(element.currentTime);
      },
      error: () => element.error && setBroken(true),
    };
    for (const [name, run] of Object.entries(on)) element.addEventListener(name, run);
    if (element.readyState >= 1) on.loadedmetadata!();
    return () => {
      for (const [name, run] of Object.entries(on)) element.removeEventListener(name, run);
    };
  }, [element, db, id]);
  useEffect(() => {
    if (!element) return;
    element.defaultPlaybackRate = element.playbackRate = speed;
  }, [element, speed]);

  const toggle = useCallback(() => {
    const e = el.current;
    if (!e) return;
    if (e.paused) void e.play().catch((error: Error) => !['AbortError', 'NotAllowedError'].includes(error.name) && setBroken(true));
    else e.pause();
  }, []);
  const skip = useCallback((by: number) => seek((el.current?.readyState ? el.current.currentTime : (wanted.current ?? 0)) + by), [seek]);
  const setSpeed = useCallback((next: number) => {
    choose(next);
    void db.local.set('recorder', 'speed', next);
  }, [db]);

  // The buttons on a lock screen, a keyboard or headphones.
  useEffect(() => {
    const session = navigator.mediaSession as MediaSession | undefined;
    if (!session || !playing) return;
    session.metadata = new MediaMetadata({ title, artist, album: 'UniNote' });
    const actions: [MediaSessionAction, MediaSessionActionHandler][] = [
      ['play', toggle], ['pause', toggle], ['seekbackward', () => skip(-15)], ['seekforward', () => skip(15)], ['seekto', (d) => d.seekTime !== undefined && seek(d.seekTime)],
    ];
    for (const [name, run] of actions) {
      try {
        session.setActionHandler(name, run);
      } catch {
        // This browser does not know that one.
      }
    }
  }, [playing, title, artist, toggle, skip, seek]);
  useEffect(() => () => {
    const session = navigator.mediaSession as MediaSession | undefined;
    if (session) session.metadata = null;
  }, []);

  return useMemo(() => ({ attach, ready, broken, playing, time, total, speed, toggle, seek, skip, setSpeed }), [attach, ready, broken, playing, time, total, speed, toggle, seek, skip, setSpeed]);
}
