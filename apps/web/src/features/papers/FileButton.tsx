import { Button, type ButtonProps, IconUpload } from '@uninote/ui';
import { useRef } from 'react';
import { useDb, useFiles } from '../../data';
import { addFiles } from './add';

/** Opens the device's own file picker. On an iPhone that offers Photos, the camera and Files. */
export function FileButton({ paperId, children = 'Add files', onPicked, ...rest }: Omit<ButtonProps, 'onClick'> & { paperId: string | null; onPicked?: () => void }) {
  const db = useDb();
  const files = useFiles();
  const picker = useRef<HTMLInputElement>(null);
  return (
    <>
      <Button icon={IconUpload} {...rest} onClick={() => picker.current?.click()}>{children}</Button>
      <input
        ref={picker} type="file" multiple hidden aria-label="Files to add"
        onChange={(e) => {
          const list = [...(e.target.files ?? [])];
          e.target.value = '';
          if (!list.length) return;
          addFiles(db, files, list, paperId);
          onPicked?.();
        }}
      />
    </>
  );
}
