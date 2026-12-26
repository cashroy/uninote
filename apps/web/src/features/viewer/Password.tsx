import { Button, TextField } from '@uninote/ui';
import { useState } from 'react';
import styles from './viewer.module.css';

/** Asks for the password of a PDF. */
export function Password({ wrong, onPassword }: { wrong: boolean; onPassword: (password: string) => void }) {
  const [password, setPassword] = useState('');
  return (
    <form
      className={styles.password}
      onSubmit={(e) => {
        e.preventDefault();
        onPassword(password);
      }}
    >
      <h2>This PDF needs a password</h2>
      <TextField
        label="Password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="off"
        error={wrong ? 'That was not it. Try again.' : null} hint="It is used once to open the file, and not kept."
      />
      <Button type="submit" variant="primary">Open</Button>
    </form>
  );
}
