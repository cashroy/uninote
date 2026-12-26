import { useLocation } from 'react-router';
import { Indicator } from './Indicator';
import styles from './recorder.module.css';

/** In the header on wide screens. Phones have no room there, so `Background` shows it at the bottom. */
export default function HeaderStatus() {
  const { pathname } = useLocation();
  return <span className={styles.inHeader} key={pathname}><Indicator /></span>;
}
