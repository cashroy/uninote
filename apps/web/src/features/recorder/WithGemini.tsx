import type { Recording } from '@uninote/core';
import { Button, Dialog } from '@uninote/ui';
import { useState } from 'react';
import { useDb, useFiles } from '../../data';
import { AiGate } from '../ask/AiGate';
import { GEMINI_OFFERED } from '../ask/service';
import { useAi } from '../ask/useAi';
import { problemWords } from '../ask/words';
import { sendToGemini } from './gemini';
import styles from './recorder.module.css';
import { useTranscripts } from './transcripts';
import { lengthText } from './words';

/** The other way to a transcript, for someone who chose Gemini with a key of their own. Asked again for every recording. */
export function WithGemini({ recording, language }: { recording: Recording; language: string }) {
  const { engine, hasKey } = useAi();
  const [open, setOpen] = useState(false);
  if (!GEMINI_OFFERED || !hasKey || engine !== 'gemini') return null;
  return (
    <>
      <Button variant="quiet" onClick={() => setOpen(true)}>Use my Gemini key instead</Button>
      {open && (
        <Dialog open onClose={() => setOpen(false)} title="Send this recording to Google?">
          <AiGate onLeave={() => setOpen(false)}><Send recording={recording} language={language} onClose={() => setOpen(false)} /></AiGate>
        </Dialog>
      )}
    </>
  );
}

function Send({ recording, language, onClose }: { recording: Recording; language: string; onClose: () => void }) {
  const [db, files] = [useDb(), useFiles()];
  const { ai } = useAi();
  const { queue } = useTranscripts();
  return (
    <div className={styles.words}>
      <p>All {lengthText(recording.durationSeconds)} of sound goes from this device to Google, with your key, and the words come back. The voices of the lecturer and anyone near you go with it.</p>
      <p>With a free key, Google may use it to improve its products and people may listen to it. Do this only if you are allowed to share the recording.</p>
      <p>It counts as about {Math.max(1, Math.round((recording.durationSeconds * 32) / 1000)).toLocaleString()} thousand tokens of your limit.</p>
      <div className={styles.buttons}>
        <Button onClick={onClose}>Cancel</Button>
        <Button
          variant="primary" onClick={() => {
            void sendToGemini({ db, files, ai, queue, words: problemWords }, recording, language);
            onClose();
          }}
        >
          Send to Google
        </Button>
      </div>
    </div>
  );
}
