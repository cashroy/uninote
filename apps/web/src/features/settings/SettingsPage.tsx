import { useEffect } from 'react';
import { useLocation } from 'react-router';
import { SETTINGS_SECTIONS } from '../../app/features';
import { Loaded } from '../../app/lazy';
import { Page } from '../../app/Page';
import styles from './settings.module.css';

export default function SettingsPage() {
  const { hash } = useLocation();
  useEffect(() => {
    const section = hash && document.getElementById(hash.slice(1));
    if (!section) return;
    // The sections above fill in one by one and push this one down, so hold on to it until they have, or until a touch.
    const observer = new ResizeObserver(() => section.scrollIntoView());
    observer.observe(section.parentElement!);
    const stop = () => observer.disconnect();
    const timer = setTimeout(stop, 2000);
    const touches = ['pointerdown', 'wheel', 'keydown'] as const;
    for (const t of touches) addEventListener(t, stop, { once: true, passive: true });
    return () => {
      stop();
      clearTimeout(timer);
      for (const t of touches) removeEventListener(t, stop);
    };
  }, [hash]);
  return (
    <Page narrow title="Settings">
      {SETTINGS_SECTIONS.filter((s) => s.shown?.() ?? true).map((s) => (
        <section key={s.id} id={s.id} aria-labelledby={`${s.id}-title`} className={styles.section}>
          <h2 id={`${s.id}-title`}>{s.title}</h2>
          <Loaded load={s.load} props={{}} />
        </section>
      ))}
    </Page>
  );
}
