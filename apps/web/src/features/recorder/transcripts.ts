import type { Database, FileStore } from '@uninote/core';
import { useSyncExternalStore } from 'react';
import { useDb, useFiles } from '../../data';
import { keepPublished } from './publish';
import { recorderService } from './service';
import { transcribeQueue } from './transcribe/queue';

const make = (db: Database, files: FileStore) => {
  const recorder = recorderService(db, files);
  return { recorder, queue: transcribeQueue(db, files, { busy: () => recorder.active }) };
};
let started = false;
/** Works through recordings that wait for a transcript, whenever this device is not recording. */
export function startTranscripts(db: Database, files: FileStore) {
  if (started) return;
  started = true;
  const { recorder, queue } = make(db, files);
  recorder.onFinish(() => queue.poke());
  queue.start();
  keepPublished(db);
}
export function useTranscripts() {
  const { queue } = make(useDb(), useFiles());
  return { queue, ...useSyncExternalStore(queue.subscribe, queue.get) };
}
