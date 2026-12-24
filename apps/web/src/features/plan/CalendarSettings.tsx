import { deviceZone, isZone, writeSettings } from '@uninote/core';
import { Button, IconRefresh, IconUpload, Select, TextField, useToast } from '@uninote/ui';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useDates, useDb, useFiles, useLibrary, useWords } from '../../data';
import { accountService } from '../account/service';
import { assignCourse, type ImportResult, undoImport } from './calendar/import';
import { forgetLink, importFile, LinkError, linkStore, refreshLink, setCourses, siteOf } from './calendar/link';
import { showTime, zoneName } from './clock';
import styles from './plan.module.css';

const summary = ({ added, updated }: ImportResult) =>
  added || updated ? [added && `${added} added`, updated && `${updated} updated`].filter(Boolean).join(', ') : 'Nothing new';

export default function CalendarSettings() {
  const db = useDb();
  const files = useFiles();
  const toast = useToast();
  const { date } = useDates();
  const { one } = useWords();
  const { papers } = useLibrary();
  const saved = useSyncExternalStore(linkStore.subscribe, linkStore.get);
  const [link, setLink] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [notes, setNotes] = useState<string[]>([]);
  const [fileCourses, setFileCourses] = useState<string[]>([]);
  const picker = useRef<HTMLInputElement>(null);
  useEffect(() => void linkStore.load(db), [db]);
  if (saved === undefined) return null;

  const done = ({ result, notes: said }: { result: ImportResult; notes: string[] }) => {
    setNotes(said);
    toast({ text: summary(result), ...(result.made.length ? { undo: () => undoImport(db, result.made) } : {}) });
  };
  const check = async (address: string) => {
    setBusy(true);
    setError(null);
    setNotes([]);
    try {
      done(await refreshLink(db, address, accountService(db, files).syncNow));
      setLink('');
    } catch (reason) {
      setError((reason as Error).message);
    }
    setBusy(false);
  };
  const addFile = async (file: File) => {
    setFileError(null);
    setNotes([]);
    try {
      const taken = await importFile(db, file);
      setFileCourses(taken.result.courses);
      done(taken);
    } catch (reason) {
      if (!(reason instanceof LinkError)) console.error(reason);
      setFileError(reason instanceof LinkError ? reason.message : 'The file could not be added. The device may be full.');
    }
  };
  const courses = [...new Set([...(saved?.courses ?? []), ...fileCourses])];
  const problem = error ?? saved?.problem;
  const checked = saved?.checkedAt ? new Date(saved.checkedAt) : null;

  return (
    <div className={styles.settings}>
      {window.uninote ? (
        <p>The calendar link works in the web version of UniNote for now. Here you can add a calendar file.</p>
      ) : saved ? (
        <>
          <div>
            <p><strong>Connected to {siteOf(saved.link)}</strong></p>
            <p className={styles.note} role="status">
              {busy ? 'Checking now.' : problem ?? (checked ? `Checked ${date(isoDay(checked), { weekday: true })}, ${showTime(checked.toTimeString().slice(0, 5))}. UniNote looks again a few times a day while it is open.` : '')}
            </p>
          </div>
          <div className={styles.buttons}>
            <Button icon={IconRefresh} disabled={busy} onClick={() => void check(saved.link)}>Check now</Button>
            <Button
              variant="quiet" disabled={busy}
              onClick={() => void forgetLink(db).then(() => {
                setError(null);
                toast({ text: 'Link removed. What it added stays in your plan.' });
              })}
            >
              Remove the link
            </Button>
          </div>
        </>
      ) : (
        <form
          className={styles.settings}
          onSubmit={(e) => {
            e.preventDefault();
            if (!siteOf(link)) setError('That is not a Moodle calendar link. It starts with https and has “export_execute.php” in it.');
            else void check(link.trim());
          }}
        >
          <div>
            <p style={{ marginBottom: 8 }}>Bring your deadlines in from Moodle. In Moodle:</p>
            <ol className={styles.steps}>
              <li>Open the calendar and choose “Import or export calendars”, then “Export calendar”.</li>
              <li>Choose all events and the longest time, then “Get calendar URL”.</li>
              <li>Copy the link and paste it here.</li>
            </ol>
          </div>
          <TextField
            label="Moodle calendar link" type="url" inputMode="url" value={link} error={error} autoComplete="off" spellCheck={false} placeholder="https://"
            onChange={(e) => {
              setLink(e.target.value);
              setError(null);
            }}
          />
          <div className={styles.buttons}><Button type="submit" disabled={busy || !link.trim()}>{busy ? 'Connecting' : 'Connect'}</Button></div>
        </form>
      )}
      {!window.uninote && (
        <p className={styles.note}>
          The link is private: anyone who has it can read your Moodle calendar. It stays on this device and does not sync, so add it on
          each device that should check for changes. The dates it brings in do sync. UniNote’s server passes the link to your Moodle and keeps no copy.
        </p>
      )}
      {notes.length > 0 && <ul className={styles.note} role="status">{notes.map((n) => <li key={n}>{n}</li>)}</ul>}
      {courses.length > 0 && papers.length > 0 && (
        <fieldset className={styles.days}>
          <legend>Which {one} are these?</legend>
          <ul className={styles.settings}>
            {courses.map((course) => (
              <li key={course} className={styles.course}>
                <span>{course}</span>
                <Select
                  label={`Where ${course} goes`} hideLabel value="" options={[{ value: '', label: `Choose a ${one}` }, ...papers.map((p) => ({ value: p.id, label: p.name }))]}
                  onChange={(paperId) => {
                    if (!paperId) return;
                    void db.write((tx) => assignCourse(tx, course, paperId)).then(async () => {
                      setFileCourses(fileCourses.filter((c) => c !== course));
                      await setCourses(db, (saved?.courses ?? []).filter((c) => c !== course));
                      toast({ text: `${course} is in ${papers.find((p) => p.id === paperId)!.name}` });
                    });
                  }}
                />
              </li>
            ))}
          </ul>
        </fieldset>
      )}
      <div>
        <Button icon={IconUpload} onClick={() => picker.current?.click()}>Add a calendar file</Button>
        <input
          ref={picker} type="file" accept=".ics,text/calendar" hidden aria-label="Calendar file"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (file) void addFile(file);
          }}
        />
        <div aria-live="polite">{fileError && <p className="u-field__error" style={{ marginTop: 8 }}>{fileError}</p>}</div>
        <p className={styles.note} style={{ marginTop: 8 }}>An .ics file from Moodle, a timetable or another calendar. Adding the same file again updates it.</p>
      </div>
      <ZonePicker />
    </div>
  );
}

const isoDay = (at: Date) => `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, '0')}-${String(at.getDate()).padStart(2, '0')}`;

function ZonePicker() {
  const db = useDb();
  const { settings } = useLibrary();
  const here = deviceZone();
  const zone = isZone(settings.timeZone) ? settings.timeZone : here;
  const zones = [...new Set([zone, here, ...(Intl.supportedValuesOf?.('timeZone') ?? [])])];
  return (
    <Select
      label="Your university’s time zone" value={zone}
      options={zones.map((z) => ({ value: z, label: z === here ? `${zoneName(z)} (this device)` : z.replaceAll('_', ' ') }))}
      onChange={(timeZone) => void writeSettings(db, { timeZone })}
      hint="Classes and deadlines stay on this clock when you travel."
    />
  );
}
