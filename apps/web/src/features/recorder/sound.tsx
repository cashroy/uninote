import type { FileRecord } from '@uninote/core';
import { Button } from '@uninote/ui';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useFiles } from '../../data';
import { fileSize } from '../viewer/format';
import styles from './recorder.module.css';

export type Sound = 'looking' | 'drive' | 'getting' | 'failed' | 'missing' | Blob;

/** The sound, if it is on this device. A long one is only fetched from Drive when asked, as that may cost mobile data. */
export function useSound(file: FileRecord | undefined): { sound: Sound; get: () => void } {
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

export function useUrl(sound: Sound, mime: string | undefined) {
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

export function SoundNotice({ sound, file, broken, onGet }: { sound: Sound; file: FileRecord | undefined; broken: boolean; onGet: () => void }) {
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
