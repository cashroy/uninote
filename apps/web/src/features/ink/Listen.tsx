import type { InkPage, Item, Recording } from '@uninote/core';
import type { Moment } from '@uninote/ink';
import { Button, IconButton, IconClose, Select } from '@uninote/ui';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router';
import { paths } from '../../app/paths';
import { useDb, useLive } from '../../data';
import { recordingNow } from '../recorder/now';
import { PlayerBar } from '../recorder/PlayerBar';
import { SoundNotice, useSound, useUrl } from '../recorder/sound';
import { usePlayer } from '../recorder/usePlayer';
import { type Heard, heardOn, laterThan, LEAD, pageAt, secondsIn } from './heard';
import styles from './ink.module.css';
import { type BoardStore, useBoard } from './store';

/** A moment to play from. `n` tells two presses on the same word apart. */
export interface Wanted {
  moment: Moment | null;
  n: number;
}

/** Plays what was being recorded while these pages were written, and shows the ink as it was put down. */
export default function Listen({ item, pages, store, wanted, onClose }: { item: Item; pages: InkPage[]; store: BoardStore; wanted: Wanted; onClose: () => void }) {
  const ids = pages.map((p) => p.id).join();
  const heard = useLive((db) => heardOn(db, ids.split(',').map((id) => ({ id }))), [ids]);
  const [chosen, setChosen] = useState<string | null>(null);
  const { moment } = wanted;
  const { recordings = [], missing = [] } = heard ?? {};
  const here = pages[store.board?.current ?? 0]?.id;
  const of = (m: Moment | null) => (m ? recordings.find((r) => secondsIn(r, m) !== null) : undefined);
  useEffect(() => setChosen(null), [wanted]);
  // The one that was asked for, else one from the page on screen, else the newest.
  const recording = recordings.find((r) => r.id === chosen) ?? (moment ? of(moment) : of(heard?.stretches.find((s) => s.pageId === here) ?? null) ?? recordings.at(-1));
  if (!heard) return null;
  const close = <IconButton icon={IconClose} label="Stop listening" onClick={onClose} />;
  if (!recording) {
    return (
      <section className={styles.listen} aria-label="Listen">
        <div className={styles.listenHead}><Absent id={moment?.recordingId ?? missing[0]} />{close}</div>
      </section>
    );
  }
  return (
    <section className={styles.listen} aria-label="Listen">
      <div className={styles.listenHead}>
        {recordings.length > 1
          ? <Select label="Recording" hideLabel value={recording.id} onChange={setChosen} options={recordings.map((r) => ({ value: r.id, label: r.title }))} />
          : <strong>{recording.title}</strong>}
        {close}
      </div>
      <Playing key={recording.id} item={item} recording={recording} heard={heard} pages={pages} store={store} wanted={chosen ? null : wanted} />
    </section>
  );
}

/** Says why there is nothing to play. */
function Absent({ id }: { id: string | undefined }) {
  const { local } = useDb();
  const state = useLive(async (db) => {
    if (!id) return 'none';
    if (recordingNow()?.recordingId === id) return 'now';
    if (await local.get('recordings', id)) return 'unfinished';
    const old = await db.recordings.get(id, { deleted: 'include' });
    return !old?.deletedAt ? 'away' : (await db.items.list({ deleted: 'only' })).some((i) => i.recordingId === id && !i.purgedAt) ? 'deleted' : 'gone';
  }, [id, local]);
  if (!state) return null;
  return (
    <p role="status">
      {{
        none: 'Nothing here was written while recording. Record a lecture and write as you listen, and you can hear it again from any word.',
        now: 'This is still being recorded. You can listen once you stop it.',
        unfinished: 'This recording was cut short and is not saved yet.',
        away: 'The recording is not on this device yet, or it was thrown away. If it is on its way, it appears here by itself.',
        deleted: 'The recording was deleted. You can still bring it back.',
        gone: 'The recording was deleted for good. Your writing is not affected.',
      }[state]}{' '}
      {state === 'unfinished' && <Link to={paths.record}>Open the recorder</Link>}
      {state === 'deleted' && <Link to={paths.deleted}>Recently deleted</Link>}
    </p>
  );
}

function Playing({ item, recording, heard, pages, store, wanted }: { item: Item; recording: Recording; heard: Heard; pages: InkPage[]; store: BoardStore; wanted: Wanted | null }) {
  const file = useLive((d) => (recording.fileId ? d.files.get(recording.fileId) : Promise.resolve(undefined)), [recording.fileId]);
  const { sound, get } = useSound(file);
  const url = useUrl(sound, file?.mime);
  const player = usePlayer({ id: recording.id, title: recording.title || item.title, artist: '', seconds: recording.durationSeconds });
  const [replay, setReplay] = useState(true);
  const { seek, toggle, ready, playing, time } = player;

  // Pressed: go there and play. When the sound is still being opened, as soon as it can.
  const waiting = useRef(false);
  const started = useRef(playing);
  started.current = playing;
  useEffect(() => {
    if (!wanted?.moment) return;
    const at = secondsIn(recording, wanted.moment);
    if (at === null) return;
    seek(at - LEAD);
    waiting.current = true;
    // Only for a new press, not when the recording is renamed or the player measures it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wanted]);
  useEffect(() => {
    if (!ready || !waiting.current) return;
    waiting.current = false;
    if (!started.current) toggle();
  }, [ready, toggle, wanted]);

  // What is still to come is faint, and the page turns to where the pen was.
  const inMemory = useBoard(store, (b) => b.open().map(([id, d]) => `${id}${d.size}`).join(), '');
  useEffect(() => {
    store.board?.setLater(replay ? laterThan(store.board, recording, time + 0.3) : new Set());
  }, [store, replay, recording, time, inMemory]);
  useEffect(() => () => store.board?.setLater(new Set()), [store]);
  const page = useMemo(() => (replay && playing ? pageAt(heard.stretches, recording, time) : null), [replay, playing, heard, recording, time]);
  const order = useRef(pages);
  order.current = pages;
  const last = useRef<string | null>(null);
  useEffect(() => {
    // Only when the writing moves on to another page, so that looking around is left alone.
    if (!page || page === last.current) return;
    last.current = page;
    const i = order.current.findIndex((p) => p.id === page);
    if (i >= 0 && i !== store.board?.current) store.board?.goTo(i);
  }, [page, store]);

  return (
    <>
      {/* The transcript is with the recording. */}
      {/* eslint-disable-next-line jsx-a11y/media-has-caption */}
      {url && <audio ref={player.attach} src={url} preload="metadata" aria-label={recording.title} />}
      <SoundNotice sound={sound} file={file} broken={player.broken} onGet={get} />
      <PlayerBar player={player} marks={recording.marks}>
        <Button size="sm" className={styles.replay} aria-pressed={replay} onClick={() => setReplay(!replay)}>{replay ? 'Show all the writing' : 'Show it as it was written'}</Button>
      </PlayerBar>
    </>
  );
}
