import type { Recording } from '@uninote/core';
import { Button, Progress, Select } from '@uninote/ui';
import { useEffect, useState } from 'react';
import { useDb } from '../../data';
import { stopSending, useSending } from './gemini';
import { isPhoneOrTablet } from './microphone';
import styles from './recorder.module.css';
import type { Problem } from './transcribe/client';
import { LANGUAGE_OPTIONS, modelFor } from './transcribe/languages';
import { modelsOffered, type QueueView } from './transcribe/queue';
import { type ModelId, sizeOf } from './transcribe/store';
import { useTranscripts } from './transcripts';
import { WithGemini } from './WithGemini';
import { aboutText } from './words';

export const sizeWords = (model: ModelId) => `${Math.round(sizeOf(model) / 1e6)} MB`;
export const DOWNLOAD_WORDS: Record<Problem, string> = {
  offline: 'The download stopped. Check your connection and try again. It carries on from where it was.',
  'not-offered': 'This copy of UniNote does not come with the part that makes transcripts.',
  damaged: 'Something changed the download on its way here, so it was not used. Try again, perhaps on another network.',
  full: 'There is not enough space on this device. Free some and try again.',
  missing: 'The browser cleared it to save space. Download it again to go on.',
  failed: 'The download did not work. Try again.',
};
const PROBLEMS: Record<QueueView['problems'][string], string> = {
  ...DOWNLOAD_WORDS,
  failed: 'This device could not make the transcript, perhaps because it ran out of memory. Close other apps and try again, or do it on another device.',
  'no-audio': 'The sound in this file could not be read.',
  'not-here': 'The sound is not on this device, and it could not be fetched from your Drive. Check your connection.',
};

/** Everything about a transcript that is not there yet: making it, how far it is, or why it cannot be made here. */
export function MakeTranscript({ recording, again }: {
  recording: Recording;
  /** There is one already, and it was asked for again. */
  again?: boolean;
}) {
  const db = useDb();
  const { queue, models, download, downloadProblem, job, problems, auto } = useTranscripts();
  const [language, setLanguage] = useState(recording.language);
  const [offered, setOffered] = useState<boolean>();
  const [chosen, setChosen] = useState(false);
  const model = modelFor(language);
  const phone = isPhoneOrTablet();
  useEffect(() => void modelsOffered(model).then(setOffered), [model]);
  const sending = useSending(recording.id);
  if (sending?.state === 'sending') {
    return (
      <section className={styles.card} aria-label="Making the transcript">
        <Progress label="Gemini is writing down what was said" value={sending.seconds / Math.max(1, sending.total)} />
        <p>Keep UniNote open until it is done. If it stops, what Google has already sent back is kept, and it can carry on from there.</p>
        <Button size="sm" onClick={() => stopSending(recording.id)}>Stop</Button>
      </section>
    );
  }
  if (!models || offered === undefined) return null;

  const own = job?.recordingId === recording.id ? job : null;
  const problem = problems[recording.id];
  if (own) {
    const rest = own.speed ? (own.total - own.seconds) / own.speed : null;
    return (
      <section className={styles.card} aria-label="Making the transcript">
        <Progress label={own.state === 'held' ? 'Waiting until you stop recording' : own.state === 'opening' ? 'Getting ready to listen' : 'Writing down what was said'} {...(own.state === 'opening' ? {} : { value: own.seconds / Math.max(1, own.total) })} />
        <p>{rest !== null && own.state === 'hearing' ? `It needs ${aboutText(rest)} more. ` : ''}You can use the rest of UniNote meanwhile. If you close it, it carries on next time.</p>
        <Button size="sm" onClick={() => void queue.cancel(recording.id)}>Stop</Button>
      </section>
    );
  }
  const loading = download?.model === model ? download : null;
  const have = models[model];
  const start = async () => {
    if (!have && !(await queue.downloadModel(model))) return;
    await queue.want(recording.id, language);
  };
  const elsewhere = recording.transcriptState === 'waiting' && recording.transcriptBy && recording.transcriptBy.deviceId !== db.deviceId && recording.transcriptBy.until > Date.now();
  // Its turn comes by itself.
  const queued = !again && recording.transcriptState === 'waiting' && have && !problem && !elsewhere && (recording.transcriptBy?.deviceId === db.deviceId || (auto && !phone));
  if (loading) {
    return (
      <section className={styles.card} aria-label="Transcript">
        <Progress label="Downloading what makes transcripts" value={loading.total ? loading.done / loading.total : 0} />
        <p>This happens once. After that it works without a connection.</p>
        <Button size="sm" onClick={queue.cancelDownload}>Stop</Button>
      </section>
    );
  }
  if (queued && !chosen) {
    return (
      <section className={styles.card} aria-label="Transcript">
        <h2>Next in line</h2>
        <p>{job ? 'Another recording comes first. ' : ''}This one starts by itself while UniNote is open.</p>
        <div className={styles.buttons}>
          <Button size="sm" onClick={() => setChosen(true)}>It is not in {LANGUAGE_OPTIONS.find((l) => l.value === recording.language)?.label ?? 'English'}</Button>
          <Button size="sm" variant="quiet" onClick={() => void queue.cancel(recording.id)}>No transcript for this one</Button>
        </div>
      </section>
    );
  }
  const failed = recording.transcriptState === 'failed';
  return (
    <section className={styles.card} aria-label="Transcript">
      <h2>{again ? 'Make the transcript again' : failed ? 'The transcript did not work' : elsewhere ? 'Another device is on it' : 'See what was said'}</h2>
      {problem ? <p role="alert">{PROBLEMS[problem]}</p> : downloadProblem?.model === model ? <p role="alert">{DOWNLOAD_WORDS[downloadProblem.problem]}</p> : null}
      {sending?.problem && <p role="alert">{sending.problem}</p>}
      {elsewhere && <p>One of your other devices is making this transcript. It appears here after both have synced.</p>}
      {again && <p>The new one replaces this one, with your corrections.</p>}
      {!elsewhere && offered && (
        <>
          <p>
            UniNote can write out a recording, so that you can read along, search it and ask about it. This happens on this device, and the sound is not sent anywhere.
            {!have && ` It needs a download of ${sizeWords(model)}, once.`}
          </p>
          {phone && <p>On a phone or tablet it is slow, warms it up, and only goes on while UniNote is on the screen. If you use UniNote on a computer with the same account, leave it to that one: it does it by itself after syncing.</p>}
          <Select label="Language spoken" options={LANGUAGE_OPTIONS} value={language} onChange={setLanguage} />
          {language !== 'en' && <p className={styles.quiet}>Expect more mistakes than in English, and more still for smaller languages.</p>}
        </>
      )}
      {!elsewhere && !offered && <p>{DOWNLOAD_WORDS['not-offered']} A recording can still be played, marked and exported.</p>}
      <div className={styles.buttons}>
        {(offered || have) && <Button onClick={() => void start()}>{elsewhere ? 'Make it here anyway' : have ? 'Make the transcript' : `Download ${sizeWords(model)} and start`}</Button>}
        {!elsewhere && <WithGemini recording={recording} language={language} />}
      </div>
    </section>
  );
}
