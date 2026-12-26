import { Button, Dialog, TextField } from '@uninote/ui';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import type { AddActionProps } from '../../app/feature';
import { paths } from '../../app/paths';
import { codeIn } from './api';
import styles from './sharing.module.css';

/** For links that cannot open here by themselves: in the desktop app, and in the app on an iPhone's Home Screen. */
export default function OpenShared({ onClose }: AddActionProps) {
  const navigate = useNavigate();
  const [link, setLink] = useState('');
  const [error, setError] = useState<string | null>(null);
  const open = () => {
    const code = codeIn(link);
    if (!code) return setError('That is not a whole link. It ends in a # and 22 letters and numbers.');
    onClose();
    void navigate(paths.shared(code));
  };
  return (
    <Dialog open onClose={onClose} title="Open something shared" onSubmit={open} footer={<><Button onClick={onClose}>Cancel</Button><Button type="submit" variant="primary">Open</Button></>}>
      <div className={styles.share}>
        <TextField
          label="Link" value={link} error={error} data-autofocus autoComplete="off" autoCapitalize="none" spellCheck={false} inputMode="url" hint="Paste the link you were sent. You will see what it is before anything is added."
          onChange={(e) => (setLink(e.target.value), setError(null))}
        />
      </div>
    </Dialog>
  );
}
