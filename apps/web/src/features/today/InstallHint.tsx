import { Button, Card } from '@uninote/ui';
import { useEffect, useState } from 'react';
import { isUninstalledIos } from '../../app/storage';
import { useDb } from '../../data';

/** Safari can delete a website's data after about a week without a visit. Installed apps are spared. */
export function InstallHint() {
  const db = useDb();
  const [show, setShow] = useState(false);
  useEffect(() => {
    if (isUninstalledIos()) void db.local.get<boolean>('today', 'installHintClosed').then((closed) => setShow(!closed));
  }, [db]);
  if (!show) return null;
  return (
    <Card style={{ marginBottom: 24 }}>
      <h2>Add UniNote to your Home Screen</h2>
      <p style={{ margin: '6px 0 14px' }}>
        Safari may clear your work if you do not open this page for a week. To keep it, tap Share, then Add to Home Screen, and use UniNote
        from there.
      </p>
      <Button
        size="sm" style={{ background: 'var(--raised)' }}
        onClick={() => {
          setShow(false);
          void db.local.set('today', 'installHintClosed', true);
        }}
      >
        Got it
      </Button>
    </Card>
  );
}
