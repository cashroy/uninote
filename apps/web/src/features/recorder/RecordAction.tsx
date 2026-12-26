import { Button, Dialog } from '@uninote/ui';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import type { AddActionProps } from '../../app/feature';
import { paths } from '../../app/paths';
import { useDb, useFiles, useWords } from '../../data';
import { PickPaper } from '../papers/PickPaper';
import { guessPlace } from './guess';
import styles from './recorder.module.css';
import { recorderService } from './service';

/** Starts a recording with one press. The first time, it says to check the university's rules. */
export default function RecordAction({ paperId, onClose }: AddActionProps) {
  const db = useDb();
  const service = recorderService(db, useFiles());
  const navigate = useNavigate();
  const { one } = useWords();
  const [step, setStep] = useState<'looking' | 'rules' | 'paper'>('looking');
  const chosen = useRef(paperId);

  const go = useCallback(async () => {
    const place = await guessPlace(db, chosen.current);
    if (!place) return setStep('paper');
    onClose();
    void service.start(place);
    void navigate(paths.record);
  }, [db, service, navigate, onClose]);
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    if (service.active) {
      onClose();
      void navigate(paths.record);
      return;
    }
    void db.local.get('recorder', 'agreed').then((agreed) => (agreed ? go() : setStep('rules')));
  }, [db, service, navigate, onClose, go]);

  if (step === 'paper') {
    return (
      <PickPaper
        title={`Which ${one} is this for?`} onClose={onClose}
        onPick={(paper) => {
          chosen.current = paper.id;
          setStep('looking');
          // The new one takes a moment to be there for everyone.
          void go();
        }}
      />
    );
  }
  return (
    <Dialog
      open={step === 'rules'} onClose={onClose} title="Before you record"
      onSubmit={() => void db.local.set('recorder', 'agreed', Date.now()).then(go)}
      footer={<><Button onClick={onClose}>Not now</Button><Button type="submit" variant="primary" data-autofocus>Start recording</Button></>}
    >
      <div className={styles.words}>
        <p>Universities have rules about recording. Many allow it for your own study, and some want you to ask first.</p>
        <ul>
          <li>Check your university&apos;s rules, and ask the teacher when you need to.</li>
          <li>Tell people when a discussion is being recorded.</li>
          <li>Do not pass a recording on unless you are allowed to.</li>
        </ul>
        <p className={styles.quiet}>The sound stays on this device, and in your own Google Drive if you turned on sync. This is shown once.</p>
      </div>
    </Dialog>
  );
}
