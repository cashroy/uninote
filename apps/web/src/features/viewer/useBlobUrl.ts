import type { FileRecord } from '@uninote/core';
import { useEffect, useState } from 'react';
import { extension } from './format';

const TYPES: Record<string, string> = {
  svg: 'image/svg+xml', jpg: 'image/jpeg', jpeg: 'image/jpeg', jfif: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', heic: 'image/heic',
  mp3: 'audio/mpeg', m4a: 'audio/mp4', wav: 'audio/wav', ogg: 'audio/ogg', oga: 'audio/ogg', opus: 'audio/ogg', flac: 'audio/flac', aac: 'audio/aac',
  mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm',
};

/** An address for showing a file, let go of when it closes. Only ever a picture, sound or video type. */
export function useBlobUrl(blob: Blob | undefined, file: Pick<FileRecord, 'name' | 'mime'>): string | undefined {
  const type = TYPES[extension(file.name)] ?? (/^(image|audio|video)\//.test(file.mime) ? file.mime : 'application/octet-stream');
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    if (!blob) return;
    const made = URL.createObjectURL(blob.slice(0, blob.size, type));
    setUrl(made);
    return () => {
      setUrl(undefined);
      URL.revokeObjectURL(made);
    };
  }, [blob, type]);
  return url;
}
