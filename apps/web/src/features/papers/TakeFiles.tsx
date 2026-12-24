import { useEffect } from 'react';
import type { AskContext } from '../../app/feature';
import { useDb, useFiles } from '../../data';
import { addFiles } from './add';

/** Effects can run twice in development, and the same drop must only be added once. */
const taken = new WeakSet<File[]>();

/** Takes files from the app frame and hands them to the tray, which shows what happens to them. */
export default function TakeFiles({ files, context, onClose }: { files: File[]; context: AskContext; onClose: () => void }) {
  const db = useDb();
  const store = useFiles();
  useEffect(() => {
    if (!taken.has(files)) {
      taken.add(files);
      addFiles(db, store, files, context.paperId);
    }
    onClose();
  }, [db, store, files, context, onClose]);
  return null;
}
