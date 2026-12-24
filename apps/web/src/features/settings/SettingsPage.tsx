import { useEffect } from 'react';
import { useLocation } from 'react-router';
import { SETTINGS_SECTIONS } from '../../app/features';
import { Loaded } from '../../app/lazy';
import { Page } from '../../app/Page';
import styles from './settings.module.css';

export default function SettingsPage() {
  const { hash } = useLocation();
  useEffect(() => {
    if (hash) document.getElementById(hash.slice(1))?.scrollIntoView();
  }, [hash]);
  return (
    <Page narrow title="Settings">
      {SETTINGS_SECTIONS.map((s) => (
        <section key={s.id} id={s.id} aria-labelledby={`${s.id}-title`} className={styles.section}>
          <h2 id={`${s.id}-title`}>{s.title}</h2>
          <Loaded load={s.load} props={{}} />
        </section>
      ))}
    </Page>
  );
}
