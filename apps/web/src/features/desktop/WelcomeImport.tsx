import { Button } from '@uninote/ui';
import { useEffect, useSyncExternalStore } from 'react';
import { useNavigate } from 'react-router';
import { paths } from '../../app/paths';
import { useDb, useFiles } from '../../data';
import styles from './desktop.module.css';
import { v1Import } from './v1/service';

/** On the first start. Someone who used version 1 sees their own library first, and needs to type nothing. */
export default function WelcomeImport() {
  const service = v1Import(useDb(), useFiles());
  const state = useSyncExternalStore(service.subscribe, service.get);
  const navigate = useNavigate();
  useEffect(() => {
    if (service.get().phase === 'idle') void service.find('look');
  }, [service]);
  const found = state.phase === 'found' && state.preview.counts.papers;
  const open = () => void navigate(paths.import);
  if (!found) return <div><Button variant="quiet" onClick={open}>Used version 1? Bring it over</Button></div>;
  return (
    <section className={styles.counts} style={{ display: 'grid', gridTemplateColumns: '1fr' }} aria-labelledby="v1-found">
      <div style={{ display: 'grid', gap: 'var(--s-2)' }}>
        <h2 id="v1-found">Your old library is on this computer</h2>
        <p>It has {found} {found === 1 ? 'paper' : 'papers'} and {state.preview.counts.files} {state.preview.counts.files === 1 ? 'file' : 'files'}. You can bring everything over, and the old one stays as it is.</p>
        <div><Button onClick={open}>Bring it over</Button></div>
      </div>
    </section>
  );
}
