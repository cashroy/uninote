import { Button, IconBack, IconButton, Progress, Select, TextField } from '@uninote/ui';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { useNavigate } from 'react-router';
import { usePageTitle } from '../../../app/Page';
import { paths } from '../../../app/paths';
import { useDb, useFiles, useLibrary } from '../../../data';
import { fileSize } from '../../viewer/format';
import styles from '../desktop.module.css';
import type { Choices, Counts, Preview, Problem, Report } from './run';
import { v1Import } from './service';

const LABELS: Partial<Record<keyof Counts, [one: string, many: string]>> = {
  papers: ['paper', 'papers'], files: ['file', 'files'], notes: ['note', 'notes'], summaries: ['summary', 'summaries'], decks: ['flashcard set', 'flashcard sets'],
  dates: ['date', 'dates'], todos: ['to-do', 'to-dos'], classes: ['class a week', 'classes a week'],
};
const WHY_NOT = {
  none: 'There is no version 1 library in the usual place on this computer. If you have a copy or a backup of it, choose its folder. That is the one with library.json in it.',
  cancelled: '',
  damaged: 'Version 1’s list of your papers could not be read. It may be damaged. If version 1 is open, close it and try again. If you have a backup, choose its folder.',
  unreadable: 'This computer would not let UniNote read the version 1 folder. Close version 1 and try again, or choose a copy of the folder.',
};

export default function ImportPage() {
  usePageTitle('Bring in version 1');
  const service = v1Import(useDb(), useFiles());
  const state = useSyncExternalStore(service.subscribe, service.get);
  const navigate = useNavigate();
  const { settings } = useLibrary();
  const [left, setLeft] = useState<Choices | null>(null);

  useEffect(() => {
    void service.unfinished().then((unfinished) => {
      setLeft(unfinished?.choices ?? null);
      // The first screen may have looked already.
      if (service.get().phase !== 'idle') return;
      // One that was chosen by hand has to be chosen again, because the app may not remember its way there.
      if (!unfinished?.picked) void service.find('look');
    });
  }, [service]);

  const leave = () => {
    if (state.phase === 'done' || state.phase === 'none') service.reset();
    void navigate(settings.welcomed ? paths.today : paths.welcome);
  };
  const choose = <Button onClick={() => void service.find('pick')}>Choose a folder</Button>;

  return (
    <div className={styles.window}>
      <div className={styles.top}>
        <IconButton icon={IconBack} label="Back" onClick={leave} />
        <span className={styles.wordmark}>UniNote</span>
      </div>
      <div className={styles.body} aria-live="polite">
        {state.phase === 'idle' && (
          <>
            <h1>{left ? 'Choose the folder again' : 'Bring in version 1'}</h1>
            <p className={styles.lede}>{left ? 'Not everything came over the last time. Choose the same folder, and it carries on from there.' : 'Choose the folder that has library.json in it.'}</p>
            <div className={styles.buttons}>{choose}{left && <Button variant="quiet" onClick={() => void service.forget().then(leave)}>Leave the rest</Button>}</div>
          </>
        )}
        {state.phase === 'looking' && <><h1>Looking for version 1</h1><Progress label="Looking" hideLabel /></>}
        {state.phase === 'none' && (
          <>
            <h1>{state.reason === 'none' ? 'Nothing found from version 1' : 'It could not be read'}</h1>
            <p className={styles.lede}>{WHY_NOT[state.reason]}</p>
            <div className={styles.buttons}>{choose}<Button variant="quiet" onClick={() => void service.find('look')}>Look again</Button></div>
          </>
        )}
        {state.phase === 'found' && (
          <Found
            key={left ? 'again' : 'first'} preview={state.preview} folder={state.found.folder} tooLarge={state.tooLarge} before={left}
            onStart={(choices) => void service.start(choices)} other={<Button variant="quiet" onClick={() => void service.find('pick')}>Choose another folder</Button>}
          />
        )}
        {state.phase === 'running' && (
          <>
            <h1>Bringing it over</h1>
            <Progress label={`${Math.min(state.done + 1, state.total)} of ${state.total}`} value={state.done / Math.max(1, state.total)} />
            <p className={styles.name} aria-hidden>{state.name || 'Getting ready'}</p>
            <p className={styles.quiet}>You can use UniNote while this runs. If you close it, this carries on the next time.</p>
            <div className={styles.buttons}>{settings.welcomed && <Button onClick={leave}>Carry on in UniNote</Button>}<Button variant="quiet" onClick={() => service.stop()}>Stop</Button></div>
          </>
        )}
        {state.phase === 'stopped' && (
          <>
            <h1>{state.why === 'student' ? 'Stopped' : 'It stopped before the end'}</h1>
            <p className={styles.lede}>
              {state.why === 'full' ? 'This computer has run out of space. Free some, then carry on.' : state.why === 'failed' ? 'Something went wrong. What came over is safe, and nothing in version 1 was changed.' : 'What came over is here to use.'}{' '}
              Carrying on starts from the first thing that is missing.
            </p>
            <div className={styles.buttons}>
              <Button variant="primary" onClick={() => void service.unfinished().then((u) => service.start(u?.choices ?? state.preview.suggested))}>Carry on</Button>
              <Button variant="quiet" onClick={leave}>Later</Button>
            </div>
          </>
        )}
        {state.phase === 'done' && (
          <Done
            report={state.report}
            onOpen={() => {
              const to = state.report.open ? paths.paper(state.report.open) : paths.today;
              service.reset();
              void navigate(to);
            }}
          />
        )}
      </div>
    </div>
  );
}

function CountList({ counts }: { counts: Counts }) {
  const shown = (Object.keys(LABELS) as (keyof Counts)[]).filter((k) => counts[k]);
  if (!shown.length) return null;
  return (
    <dl className={styles.counts}>
      {shown.map((k) => <div key={k}><dt>{LABELS[k]![counts[k] === 1 ? 0 : 1]}</dt><dd>{counts[k].toLocaleString()}</dd></div>)}
    </dl>
  );
}

function Problems({ list, title }: { list: readonly Problem[]; title: string }) {
  if (!list.length) return null;
  return (
    <section className={styles.block}>
      <h2>{title}</h2>
      {/* It scrolls, so it has to be reachable with the keyboard. */}
      {/* eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex */}
      <ul className={styles.problems} tabIndex={0} aria-label={title}>
        {list.map((p, i) => <li key={i}>{p.what}<small>{p.where ? `${p.where}. ` : ''}{p.why}.</small></li>)}
      </ul>
    </section>
  );
}

function Found({ preview, folder, tooLarge, before, onStart, other }: { preview: Preview; folder: string; tooLarge: string | null; before: Choices | null; onStart: (choices: Choices) => void; other: React.ReactNode }) {
  const { term } = useLibrary();
  const [current, setCurrent] = useState(before ? before.current : preview.suggested.current);
  const [start, setStart] = useState((before ?? preview.suggested).start ?? '');
  const { counts, semesters, problems } = preview;
  const chosen = semesters.find((s) => s.id === current);
  const nothing = !Object.values(counts).some(Boolean);
  if (nothing) return <><h1>Nothing to bring over</h1><p className={styles.lede}>The library in {folder} is empty.</p><div className={styles.buttons}>{other}</div></>;
  return (
    <>
      <div>
        <h1>{before ? 'Carry on bringing it over' : 'Your version 1 library'}</h1>
        <p className={styles.lede}>This copies everything below into the new UniNote. The old library is only read, and stays exactly as it is.</p>
      </div>
      <CountList counts={counts} />
      <div className={styles.block}>
        <Select
          label="Which semester are you in now?" value={current ?? ''} onChange={(v) => setCurrent(v || null)}
          options={[...semesters.map((s) => ({ value: s.id, label: s.name })).reverse(), { value: '', label: 'None of these' }]}
          hint={chosen ? `${chosen.papers.join(', ')}.${semesters.length > 1 ? ' The others go in the archive, where you can still open them.' : ''}` : 'Everything goes in the archive, where you can still open it.'}
        />
        {chosen && !term && (
          <TextField label="First day of classes" type="date" value={start} onChange={(e) => setStart(e.target.value)} hint="For week numbers. You can leave it empty and set it later." />
        )}
      </div>
      {tooLarge && <p role="alert" className={styles.error}>{tooLarge} Free some space first, or it will stop partway.</p>}
      <div className={styles.buttons}>
        <Button variant="primary" size="lg" onClick={() => onStart({ current, start: start || null })}>{before ? 'Carry on' : 'Bring it all over'}</Button>
        {other}
      </div>
      <p className={styles.quiet}>
        {counts.bytes > 0 && `The files take ${fileSize(counts.bytes)}. `}Sign-ins, AI keys, linked calendars and the knowledge graph do not come over. You can add the first three again in Settings.
      </p>
      <Problems list={problems} title={`${problems.length === 1 ? '1 thing' : `${problems.length} things`} that cannot come over`} />
    </>
  );
}

function Done({ report, onOpen }: { report: Report; onOpen: () => void }) {
  const { added, already, problems } = report;
  const some = Object.values(added).some(Boolean);
  return (
    <>
      <div>
        <h1>{some ? 'It is all here' : 'Everything was here already'}</h1>
        <p className={styles.lede}>
          {some ? 'This is what came over. Version 1 and its library are still on this computer, just as they were.' : 'Nothing new was found in version 1.'}
          {some && already > 0 && ` ${already.toLocaleString()} more ${already === 1 ? 'was' : 'were'} here from before.`}
        </p>
      </div>
      <CountList counts={added} />
      <div className={styles.buttons}><Button variant="primary" size="lg" onClick={onOpen}>Start using UniNote</Button></div>
      <Problems list={problems} title={`${problems.length === 1 ? '1 thing' : `${problems.length} things`} did not come over`} />
    </>
  );
}
