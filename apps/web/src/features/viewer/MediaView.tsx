import { Button, useToast } from '@uninote/ui';
import { useEffect, useState } from 'react';
import { useDb } from '../../data';
import { formatOf } from './format';
import { Problem } from './Problem';
import type { ViewerProps } from './types';
import { useBlobUrl } from './useBlobUrl';
import styles from './viewer.module.css';

/** The browser's own player. A recording has a screen of its own, with a transcript, and this can become one. */
export default function MediaView({ blob, file, item, bar, onDownload }: ViewerProps) {
  const url = useBlobUrl(blob, file);
  const [broken, setBroken] = useState(false);
  useEffect(() => bar.ready({ unit: 'part', total: 1 }), [bar]);
  const db = useDb();
  const toast = useToast();
  const listen = async () => {
    const [{ prepareAudio, makeRecording }] = await Promise.all([import('../recorder/import')]);
    const sound = await prepareAudio(new File([blob], file.name, { type: file.mime }));
    if (!sound) return toast({ text: 'There is no sound in this file that can be read' });
    const undo = await makeRecording(db, item, file, sound.seconds);
    toast({ text: 'Now a recording, with room for a transcript', undo });
  };
  if (broken) return <Problem onDownload={onDownload}>This browser cannot play this kind of file.</Problem>;
  const props = { src: url, controls: true, 'aria-label': item.title, onError: () => url && setBroken(true) };
  return (
    <div className={styles.media}>
      {/* Students' own files have no captions to offer. */}
      {/* eslint-disable-next-line jsx-a11y/media-has-caption */}
      {url && (formatOf(file) === 'video' ? <video playsInline {...props} /> : <audio {...props} />)}
      <Button onClick={() => void listen()}>Get a transcript</Button>
    </div>
  );
}
