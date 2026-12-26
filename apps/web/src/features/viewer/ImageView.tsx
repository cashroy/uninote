import { type CSSProperties, useState } from 'react';
import { PageArea } from './PageArea';
import { Problem } from './Problem';
import type { ViewerProps } from './types';
import { useBlobUrl } from './useBlobUrl';
import styles from './viewer.module.css';

/** Shown as a picture, where a script inside an SVG cannot run and nothing is fetched. */
export default function ImageView({ blob, file, item, target, bar, onDownload }: ViewerProps) {
  const url = useBlobUrl(blob, file);
  const [size, setSize] = useState<{ w: number; h: number } | 'broken' | null>(null);
  if (size === 'broken') return <Problem onDownload={onDownload}>This browser cannot show this kind of picture, or the file is damaged.</Problem>;
  return (
    <PageArea unit="page" total={1} ready={!!size} target={target} bar={bar} className={styles.picture} findable={false}>
      {url && (
        <img
          src={url} alt={item.title} draggable={false} style={size ? { '--w': size.w, '--h': size.h } as CSSProperties : undefined} data-ready={!!size}
          onLoad={(e) => {
            // An SVG without a size of its own reports none.
            const { naturalWidth: w, naturalHeight: h } = e.currentTarget;
            setSize({ w: w || 800, h: h || 600 });
          }}
          onError={() => setSize('broken')}
        />
      )}
    </PageArea>
  );
}
