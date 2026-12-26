import { Button, Progress } from '@uninote/ui';
import { useEffect, useState } from 'react';
import { useLive } from '../../data';
import { fileSize } from '../viewer/format';
import { DOWNLOAD_WORDS, sizeWords } from './MakeTranscript';
import { isPhoneOrTablet, MB_AN_HOUR } from './microphone';
import styles from './recorder.module.css';
import { modelsOffered } from './transcribe/queue';
import type { ModelId } from './transcribe/store';
import { useTranscripts } from './transcripts';

const LIST: { id: ModelId; name: string; about: string }[] = [
  { id: 'english', name: 'English', about: 'Moonshine Base, made by Moonshine AI. MIT licence.' },
  { id: 'many', name: 'Other languages', about: 'Whisper Base, made by OpenAI. MIT licence.' },
];

export default function RecordingSettings() {
  const { queue, models, download, downloadProblem, auto } = useTranscripts();
  const [offered, setOffered] = useState<boolean>();
  useEffect(() => void modelsOffered('english').then(setOffered), []);
  const used = useLive(async (db) => {
    const recordings = (await db.recordings.list()).filter((r) => r.fileId);
    const sizes = await Promise.all([...new Set(recordings.map((r) => r.fileId!))].map(async (id) => (await db.files.get(id))?.size ?? 0));
    return { count: recordings.length, bytes: sizes.reduce((a, b) => a + b, 0) };
  }, []);
  if (!models || offered === undefined || !used) return null;
  return (
    <div className={styles.models}>
      <p>
        {used.count ? `${used.count} ${used.count === 1 ? 'recording takes' : 'recordings take'} up ${fileSize(used.bytes)}. ` : ''}An hour is about {MB_AN_HOUR} MB, here and, when you sync, in your Google Drive.
      </p>
      <p className={styles.quiet}>Transcripts are made on this device, and the sound is not sent anywhere. That needs a download, which stays here so that it works without a connection.</p>
      {!offered && !models.english && !models.many && <p role="status">{DOWNLOAD_WORDS['not-offered']}</p>}
      {(offered || models.english || models.many) && LIST.map(({ id, name, about }) => {
        const own = download?.model === id ? download : null;
        return (
          <div key={id} className={styles.model}>
            <div>
              <strong>{name}</strong>
              <p className={styles.quiet}>{models[id] ? 'On this device' : 'Not downloaded'}, {sizeWords(id)}. {about}</p>
              {downloadProblem?.model === id && <p role="alert">{DOWNLOAD_WORDS[downloadProblem.problem]}</p>}
            </div>
            {own
              ? <Button aria-label={`Stop downloading ${name}`} onClick={queue.cancelDownload}>Stop</Button>
              : models[id]
                ? <Button aria-label={`Remove ${name}`} onClick={() => void queue.removeModel(id)}>Remove</Button>
                : <Button aria-label={`Download ${name}`} disabled={!!download} onClick={() => void queue.downloadModel(id)}>Download</Button>}
            {own && <Progress label={`Downloading ${name}`} value={own.total ? own.done / own.total : 0} />}
          </div>
        );
      })}
      {(models.english || models.many) && !isPhoneOrTablet() && (
        <label className={styles.tick}>
          <input type="checkbox" checked={auto} onChange={(e) => void queue.setAuto(e.target.checked)} />
          Make a transcript of new recordings by itself
        </label>
      )}
    </div>
  );
}
