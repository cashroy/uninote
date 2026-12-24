import { useEffect, useState } from 'react';
import { formatOf } from './format';
import { Problem } from './Problem';
import type { ViewerProps } from './types';
import { useBlobUrl } from './useBlobUrl';
import styles from './viewer.module.css';

/** The browser's own player. Transcripts come with recordings, in a later milestone. */
export default function MediaView({ blob, file, item, bar, onDownload }: ViewerProps) {
  const url = useBlobUrl(blob, file);
  const [broken, setBroken] = useState(false);
  useEffect(() => bar.ready({ unit: 'part', total: 1 }), [bar]);
  if (broken) return <Problem onDownload={onDownload}>This browser cannot play this kind of file.</Problem>;
  const props = { src: url, controls: true, 'aria-label': item.title, onError: () => url && setBroken(true) };
  return (
    <div className={styles.media}>
      {/* Students' own files have no captions to offer. */}
      {/* eslint-disable-next-line jsx-a11y/media-has-caption */}
      {url && (formatOf(file) === 'video' ? <video playsInline {...props} /> : <audio {...props} />)}
    </div>
  );
}
