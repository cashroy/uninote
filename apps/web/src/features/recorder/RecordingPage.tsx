import type { FileRecord, Item, Paper, Recording, RecordingMark } from '@uninote/core';
import {
  Button, cx, Dialog, IconBack, IconBeside, IconButton, IconClose, IconDownload, IconEdit, IconMore, IconRefresh, Menu, type MenuItem, TextField, useToast,
} from '@uninote/ui';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router';
import { Loaded } from '../../app/lazy';
import { paths } from '../../app/paths';
import { useDb, useFiles, useLive } from '../../data';
import { placeLabel } from '../papers/kinds';
import { useItemMenu } from '../papers/useItemMenu';
import { clockText, startOfPage } from '../search/place';
import { saveBlob } from '../viewer/download';
import { fileSize } from '../viewer/format';
import { useVisibleHeight } from '../viewer/useVisibleHeight';
import viewer from '../viewer/viewer.module.css';
import { useSending } from './gemini';
import { MakeTranscript } from './MakeTranscript';
import { PlayerBar } from './PlayerBar';
import styles from './recorder.module.css';
import { Transcript } from './TranscriptLines';
import { asText, asVtt, findLine, lineAt, linesOf } from './transcript';
import { useTranscripts } from './transcripts';
import { usePlayer } from './usePlayer';
import { lengthText } from './words';

const beside = () => import('../viewer/NotesBeside');
const typingIn = (el: EventTarget | null) => !!(el as Element | null)?.closest?.('input:not([type=range]), textarea, select, [contenteditable="true"]');

export default function RecordingPage({ item }: { item: Item }) {
  const found = useLive(async (db) => {
    const recording = await db.recordings.get(item.recordingId!);
    const fileId = recording?.fileId ?? item.fileId;
    return { recording, paper: await db.papers.get(item.paperId), file: fileId ? await db.files.get(fileId) : undefined };
  }, [item.recordingId, item.paperId, item.fileId]);
  if (!found?.recording) return null;
  return <Open item={item} recording={found.recording} paper={found.paper} file={found.file} />;
}

type Sound = 'looking' | 'drive' | 'getting' | 'failed' | 'missing' | Blob;

/** The sound, if it is on this device. A long one is only fetched from Drive when asked, as that may cost mobile data. */
function useSound(file: FileRecord | undefined): { sound: Sound; get: () => void } {
  const files = useFiles();
  const [sound, setSound] = useState<Sound>('looking');
  const record = useRef(file);
  record.current = file;
  const id = file?.id;
  useEffect(() => {
    if (!id) return setSound('missing');
    let timer: ReturnType<typeof setTimeout>;
    let stopped = false;
    const look = async () => {
      const blob = await files.read(record.current!).catch(() => undefined);
      if (stopped) return;
      if (blob) return setSound(blob);
      setSound((s) => (s === 'getting' || s === 'failed' ? s : files.source ? 'drive' : 'missing'));
      // Sync may be bringing it, or may only just have signed in.
      timer = setTimeout(() => void look(), 3000);
    };
    void look();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [files, id]);
  const get = useCallback(() => {
    setSound('getting');
    void files.open(record.current!).then((blob) => setSound(blob ?? 'missing'), () => setSound('failed'));
  }, [files]);
  return { sound, get };
}

function useUrl(sound: Sound, mime: string | undefined) {
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    if (!(sound instanceof Blob)) return;
    const made = URL.createObjectURL(sound.slice(0, sound.size, /^(audio|video)\//.test(mime ?? '') ? mime : 'audio/mpeg'));
    setUrl(made);
    return () => {
      setUrl(undefined);
      URL.revokeObjectURL(made);
    };
  }, [sound, mime]);
  return url;
}

function Open({ item, recording, paper, file }: { item: Item; recording: Recording; paper: Paper | undefined; file: FileRecord | undefined }) {
  const db = useDb();
  const navigate = useNavigate();
  const toast = useToast();
  const root = useVisibleHeight();
  const [side, setSide] = useState<{ note: string | null } | null>(null);
  const [fixing, setFixing] = useState(false);
  const [again, setAgain] = useState(false);
  const { sound, get } = useSound(file);
  const url = useUrl(sound, file?.mime);
  const video = !!file?.mime.startsWith('video/');
  const player = usePlayer({ id: recording.id, title: item.title, artist: paper?.name ?? '', seconds: recording.durationSeconds });
  const { job } = useTranscripts();
  const sending = useSending(recording.id)?.state === 'sending';
  const making = job?.recordingId === recording.id;
  const lines = useMemo(() => linesOf(recording), [recording]);
  const shown = making ? job.lines : lines;
  const done = recording.transcriptState === 'done' && !making;
  const active = lineAt(shown, player.time);
  // Once it is being made again, the question is answered.
  useEffect(() => void ((!done || sending) && setAgain(false)), [done, sending]);

  const back = useCallback(() => {
    if (((window.history.state as { idx?: number } | null)?.idx ?? 0) > 0) void navigate(-1);
    else void navigate(paper ? paths.paper(paper.id) : paths.today, { replace: true });
  }, [navigate, paper]);
  const menu = useItemMenu(item, { onDeleted: back });

  // A link can point at a moment, and at the words said there.
  const { key } = useLocation();
  const [query] = useSearchParams();
  const [asked, words] = [Number(query.get('page')) || null, query.get('text')];
  const [found, setFound] = useState(-1);
  const went = useRef('');
  const reading = useRef<HTMLDivElement>(null);
  const show = useCallback((line: number, smooth = true) => {
    const quiet = matchMedia('(prefers-reduced-motion: reduce)').matches;
    reading.current?.querySelector(`[data-line="${line}"]`)?.scrollIntoView({ block: 'center', behavior: smooth && !quiet ? 'smooth' : 'auto' });
  }, []);
  const { seek } = player;
  useEffect(() => {
    if ((!asked && !words) || went.current === key) return;
    went.current = key;
    const line = words ? findLine(lines, words, asked) : -1;
    const at = lines[line]?.start ?? (asked ? startOfPage(asked) : 0);
    seek(at);
    setFound(line);
    // After the lines are drawn.
    requestAnimationFrame(() => show(line >= 0 ? line : lineAt(lines, at), false));
  }, [asked, words, key, lines, seek, show]);

  // Moves along with the sound, until someone scrolls to read something else.
  const [following, setFollowing] = useState(true);
  useEffect(() => {
    if (following && player.playing && active >= 0) show(active);
  }, [following, player.playing, active, show]);
  const wander = () => player.playing && setFollowing(false);

  const setMarks = useCallback((marks: RecordingMark[]) => db.recordings.update(recording.id, { marks: [...marks].sort((a, b) => a.at - b.at) }), [db, recording.id]);
  const mark = useCallback(() => {
    const at = Math.round(player.time * 10) / 10;
    if (recording.marks.some((m) => Math.abs(m.at - at) < 1)) return;
    void setMarks([...recording.marks, { at, label: '' }]).then(() => toast({ text: `Marked ${clockText(at)}`, undo: () => setMarks(recording.marks) }));
  }, [player.time, recording.marks, setMarks, toast]);

  const keys = useRef({ player, back, mark });
  keys.current = { player, back, mark };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing || e.ctrlKey || e.metaKey || e.altKey || document.querySelector('dialog[open], [role=menu]')) return;
      const { player: p, ...k } = keys.current;
      const run = (work: () => void) => {
        e.preventDefault();
        work();
      };
      if (e.key === 'Escape') return run(() => (typingIn(e.target) ? (document.activeElement as HTMLElement).blur() : k.back()));
      if (typingIn(e.target)) return;
      // Space on a button presses that button.
      if (e.key === ' ' && !(e.target as Element).closest?.('button, a')) return run(p.toggle);
      if (e.key === 'k') return run(p.toggle);
      if (e.key === 'm') return run(k.mark);
      if ((e.target as Element).matches?.('input[type=range]')) return;
      if (e.key === 'ArrowLeft' || e.key === 'j') return run(() => p.skip(-15));
      if (e.key === 'ArrowRight' || e.key === 'l') return run(() => p.skip(15));
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, []);

  const safe = item.title.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'Recording';
  const more: MenuItem[] = [
    ...(done && lines.length ? [
      { label: 'Save transcript as text', icon: IconDownload, onSelect: () => saveBlob(new Blob([asText(item.title, lines)], { type: 'text/plain' }), `${safe}.txt`) },
      { label: 'Save as captions', icon: IconDownload, onSelect: () => saveBlob(new Blob([asVtt(lines)], { type: 'text/vtt' }), `${safe}.vtt`) },
    ] : []),
    ...(done ? [{ label: 'Make the transcript again', icon: IconRefresh, onSelect: () => setAgain(true) }] : []),
    ...(done ? (['line'] as const) : []),
    ...menu.items,
  ];
  const when = new Date(recording.recordedAt).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
  const detail = [paper?.name, placeLabel(item), when, lengthText(player.total)].filter(Boolean).join(' · ');
  const media = { ref: player.attach, src: url, preload: 'metadata', 'aria-label': item.title };
  const pick = useCallback((line: { start: number }) => {
    seek(line.start);
    setFound(-1);
    setFollowing(true);
  }, [seek]);
  return (
    <div ref={root} className={viewer.window}>
      <title>{`${item.title} · UniNote`}</title>
      <header className={viewer.top}>
        <IconButton icon={IconBack} label={`Back to ${paper?.name ?? 'Today'}`} keys="esc" onClick={back} />
        <div className={viewer.name}><h1>{item.title}</h1><p>{detail}</p></div>
        <IconButton icon={IconBeside} label={side ? 'Hide note' : 'Note beside this'} aria-pressed={!!side} className={cx(side && viewer.on)} onClick={() => setSide(side ? null : { note: null })} />
        <Menu label={item.title} items={more}><IconButton icon={IconMore} label="More" /></Menu>
      </header>
      <div className={cx(viewer.body, side && viewer.withSide)}>
        <div className={viewer.stage}>
          <div className={styles.listen}>
            {/* Scrolling with the wheel, a finger or the keys means reading somewhere else. */}
            {/* eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex, jsx-a11y/no-noninteractive-element-interactions -- it scrolls, so the keyboard has to reach it */}
            <div ref={reading} className={styles.reading} tabIndex={0} role="region" aria-label="Recording" onWheel={wander} onTouchMove={wander} onKeyDown={(e) => /^(Page|Home|End|ArrowUp|ArrowDown)/.test(e.key) && wander()}>
              <div className={styles.column}>
                {/* Students' own files have no captions to offer. The transcript is below. */}
                {/* eslint-disable-next-line jsx-a11y/media-has-caption */}
                {url && (video ? <video playsInline className={styles.video} {...media} /> : <audio {...media} />)}
                <SoundNotice sound={sound} file={file} broken={player.broken} onGet={get} />
                {recording.marks.length > 0 && <Marks marks={recording.marks} onGo={(at) => (seek(at), setFollowing(true))} onChange={setMarks} />}
                {(!done || sending) && <MakeTranscript recording={recording} />}
                {(done || making) && (
                  <section>
                    <div className={styles.head}>
                      <h2>What was said</h2>
                      {done && lines.length > 0 && <Button size="sm" icon={IconEdit} aria-pressed={fixing} onClick={() => setFixing(!fixing)}>{fixing ? 'Done correcting' : 'Correct mistakes'}</Button>}
                    </div>
                    {done && (
                      <p className={styles.quiet} role={fixing ? 'status' : undefined}>
                        {!lines.length ? 'No speech was found in this recording.' : fixing ? 'Press a line to correct it.' : 'Written by a computer, so names and terms can be wrong. Press a line to hear it.'}
                      </p>
                    )}
                    <Transcript recording={done ? recording : undefined} lines={shown} active={active} found={found} fixing={fixing && done} onPick={pick} />
                  </section>
                )}
              </div>
            </div>
            <PlayerBar player={player} marks={recording.marks} onMark={mark}>
              {!following && player.playing && active >= 0 && <Button size="sm" className={styles.follow} onClick={() => setFollowing(true)}>Follow along</Button>}
            </PlayerBar>
          </div>
        </div>
        {side && <Loaded load={beside} props={{ item, noteId: side.note, onNote: (note: string | null) => setSide({ note }), onClose: () => setSide(null) }} />}
      </div>
      {menu.dialogs}
      <Dialog open={again} onClose={() => setAgain(false)} title="Transcript">
        <MakeTranscript again recording={recording} />
      </Dialog>
    </div>
  );
}

function SoundNotice({ sound, file, broken, onGet }: { sound: Sound; file: FileRecord | undefined; broken: boolean; onGet: () => void }) {
  if (broken) return <p className={styles.alarm} role="alert"><span><strong>This browser cannot play this recording.</strong> Download it from the menu, or open UniNote in another browser.</span></p>;
  if (sound instanceof Blob || sound === 'looking') return null;
  if (sound === 'missing') return <p className={styles.alarm} role="status"><span><strong>The sound is not on this device.</strong> It appears by itself once it arrives. Until then, listen on the device it was recorded on.</span></p>;
  return (
    <div className={styles.alarm} role="status">
      <span>{sound === 'getting' ? 'Fetching the sound from your Drive' : sound === 'failed' ? 'The sound could not be fetched from your Drive. Check your connection.' : `The sound is in your Drive${file ? `, ${fileSize(file.size)}` : ''}.`}</span>
      {sound !== 'getting' && <Button size="sm" onClick={onGet}>{sound === 'failed' ? 'Try again' : 'Download to listen'}</Button>}
    </div>
  );
}

function Marks({ marks, onGo, onChange }: { marks: RecordingMark[]; onGo: (at: number) => void; onChange: (marks: RecordingMark[]) => Promise<unknown> }) {
  const toast = useToast();
  const [naming, setNaming] = useState<RecordingMark | null>(null);
  const [text, setText] = useState('');
  return (
    <section aria-label="Marks">
      <ul className={styles.chips}>
        {marks.map((m) => (
          <li key={m.at} className={styles.chip}>
            <button type="button" onClick={() => onGo(m.at)}><span className={styles.time}><span className="u-hidden">Go to </span>{clockText(m.at)}</span>{m.label && <span>{m.label}</span>}</button>
            <Menu
              label={`Mark at ${clockText(m.at)}`}
              items={[
                { label: m.label ? 'Rename' : 'Name', icon: IconEdit, onSelect: () => (setText(m.label), setNaming(m)) },
                { label: 'Remove', icon: IconClose, onSelect: () => void onChange(marks.filter((x) => x !== m)).then(() => toast({ text: 'Mark removed', undo: () => onChange(marks) })) },
              ]}
            >
              <IconButton icon={IconMore} label={`About the mark at ${clockText(m.at)}`} />
            </Menu>
          </li>
        ))}
      </ul>
      {naming && (
        <Dialog
          open onClose={() => setNaming(null)} title={`Mark at ${clockText(naming.at)}`} footer={<Button type="submit" variant="primary">Save</Button>}
          onSubmit={() => {
            void onChange(marks.map((x) => (x.at === naming.at ? { ...x, label: text.trim() } : x)));
            setNaming(null);
          }}
        >
          <TextField label="Name" value={text} maxLength={100} onChange={(e) => setText(e.target.value)} data-autofocus />
        </Dialog>
      )}
    </section>
  );
}
