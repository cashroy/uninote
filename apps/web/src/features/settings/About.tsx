import styles from './settings.module.css';

export default function About() {
  return (
    <>
      <dl className={styles.facts}>
        <div><dt>Version</dt><dd>{window.uninote?.version ?? __APP_VERSION__}</dd></div>
        <div><dt>Font</dt><dd>LT Superior by LyonsType, SIL Open Font License</dd></div>
        <div><dt>Icons</dt><dd>Lucide, ISC licence</dd></div>
      </dl>
    </>
  );
}
