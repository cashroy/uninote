import { Button, useToast } from '@uninote/ui';
import { useState } from 'react';
import shell from '../../app/Shell.module.css';
import { isBusy } from './busy';
import { useUpdates } from './useUpdates';

/** Says that a newer version is here. Nothing happens until the student presses something or closes the app. */
export default function UpdateBar() {
  const update = useUpdates();
  const toast = useToast();
  const [later, setLater] = useState<string | null>(null);
  if (!update || (update.state !== 'ready' && update.state !== 'by-hand') || later === update.version) return null;
  const restart = () => {
    if (isBusy()) return toast({ text: 'Wait until the recording or import has finished' });
    void window.uninote!.updates.restart();
  };
  return (
    <div className={shell.update}>
      {update.state === 'ready' ? (
        <>
          <span>A new version of UniNote is ready. It goes in when you close the app.</span>
          <Button size="sm" onClick={restart}>Restart now</Button>
        </>
      ) : (
        <>
          <span>UniNote {update.version} is out.</span>
          <Button size="sm" onClick={() => void window.uninote!.updates.openDownloads()}>Get it from the website</Button>
        </>
      )}
      <Button size="sm" variant="quiet" onClick={() => setLater(update.version)}>Later</Button>
    </div>
  );
}
