import { Button } from '@uninote/ui';
import { useNavigate } from 'react-router';
import { paths } from '../../app/paths';
import settings from '../settings/settings.module.css';
import { useUpdates } from './useUpdates';

export default function ComputerSettings() {
  const navigate = useNavigate();
  const update = useUpdates();
  const words = !update ? '' : {
    idle: 'It looks for a new version by itself while it is open.',
    off: 'This copy does not update itself.',
    checking: 'Looking for a new version.',
    current: 'You have the newest version.',
    failed: 'It could not look for a new version. You may be offline.',
    downloading: 'Fetching a new version. You can carry on.',
    ready: 'A new version is ready. It goes in when you close the app.',
    'by-hand': `Version ${'version' in update ? update.version : ''} is out. This copy cannot update itself, so get it from the website. Your library stays where it is.`,
  }[update.state];
  const row = (name: string, hint: string, button: React.ReactNode) => (
    <div className={settings.row}>
      <div>
        <h3 className={settings.name}>{name}</h3>
        <p className={settings.hint}>{hint}</p>
      </div>
      {button}
    </div>
  );
  return (
    <div className={settings.rows}>
      <div role="status">
        {row('Updates', words, update?.state === 'by-hand'
          ? <Button onClick={() => void window.uninote!.updates.openDownloads()}>Open the website</Button>
          : update && !['off', 'ready', 'downloading'].includes(update.state) && <Button disabled={update.state === 'checking'} onClick={() => void window.uninote!.updates.check()}>Check now</Button>)}
      </div>
      {row('Version 1', 'Bring over everything from the old UniNote on this computer. The old library is only read, and stays as it is.', <Button onClick={() => void navigate(paths.import)}>Bring it over</Button>)}
      {row('Moodle (Beta)', 'Sign in to your Moodle and pick files to bring in.', <Button onClick={() => void navigate(paths.moodle)}>Connect Moodle</Button>)}
    </div>
  );
}
