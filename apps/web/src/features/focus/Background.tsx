import { useToast } from '@uninote/ui';
import { useEffect } from 'react';
import { useNavigate } from 'react-router';
import { paths } from '../../app/paths';
import { useDb } from '../../data';
import { chime, wantsSound } from './sound';
import { focusService } from './timer';

/** Says when a session ends, on whatever screen the student is. */
export default function Background() {
  const service = focusService(useDb());
  const toast = useToast();
  const navigate = useNavigate();
  useEffect(
    () => service.onEnd((finished) => {
      // One that ended a while ago, while the device slept, is old news and stays quiet.
      if (wantsSound() && Date.now() - finished.endedAt < 60_000) chime();
      if (location.pathname.endsWith('/focus')) return;
      toast({
        text: finished.kind === 'focus' ? `Focus session done: ${finished.minutes} min` : 'Break over',
        action: { label: 'Open', run: () => void navigate(paths.focus) },
      });
    }),
    [service, toast, navigate],
  );
  return null;
}
