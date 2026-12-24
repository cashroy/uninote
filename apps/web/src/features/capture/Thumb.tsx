import { useEffect, useState } from 'react';
import { useDb, useFiles } from '../../data';
import styles from './capture.module.css';

/** A small picture, from a file just picked or one already kept. */
export function Thumb({ photo, fileId, alt }: { photo?: Blob; fileId?: string; alt: string }) {
  const db = useDb();
  const files = useFiles();
  const [url, setUrl] = useState<string | null>(null);
  const [broken, setBroken] = useState(false);
  useEffect(() => {
    let made: string | null = null;
    let stopped = false;
    void (async () => {
      const file = fileId ? await db.files.get(fileId) : undefined;
      const blob = photo ?? (file && (await files.open(file)));
      if (stopped || !blob) return;
      made = URL.createObjectURL(blob);
      setUrl(made);
    })().catch(() => setBroken(true));
    return () => {
      stopped = true;
      if (made) URL.revokeObjectURL(made);
    };
  }, [db, files, photo, fileId]);
  return <span className={styles.thumb}>{url && !broken ? <img src={url} alt={alt} onError={() => setBroken(true)} /> : <span>{alt}</span>}</span>;
}
