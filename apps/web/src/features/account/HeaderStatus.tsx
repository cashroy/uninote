import { IconAlert, IconButton, IconOffline, IconRefresh } from '@uninote/ui';
import { useNavigate } from 'react-router';
import { paths } from '../../app/paths';
import { useAccount } from './useAccount';
import { troubleWith } from './words';

/** Quiet while things work. Only shows when there is something to know. */
export default function HeaderStatus() {
  const { phase, sync } = useAccount();
  const navigate = useNavigate();
  if (phase !== 'signed-in') return null;
  const open = () => void navigate(paths.settings('account'));
  const trouble = troubleWith(sync);
  if (trouble) return <IconButton icon={IconAlert} label={trouble.title} onClick={open} />;
  if (sync.status === 'offline') return <IconButton icon={IconOffline} label="Offline. Changes are saved on this device" onClick={open} />;
  // A new device: say why the app still looks empty.
  if (sync.status === 'syncing' && !sync.lastSyncedAt) return <IconButton icon={IconRefresh} label="Getting your notes from Drive" onClick={open} />;
  if (sync.status === 'syncing' && sync.total) return <IconButton icon={IconRefresh} label={`Syncing files, ${sync.done} of ${sync.total}`} onClick={open} />;
  return null;
}
