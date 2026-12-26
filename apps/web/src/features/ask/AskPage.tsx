import { Button, IconAsk, IconButton, IconDelete, ListRow, useToast } from '@uninote/ui';
import { Link } from 'react-router';
import { Page } from '../../app/Page';
import { paths } from '../../app/paths';
import { useDb, useLibrary } from '../../data';
import { AskForm } from './AskForm';
import styles from './ask.module.css';
import { clearAsked, removeAsked, restoreAsked } from './store';
import { useAsked } from './useAsked';

/** Ask something, and find what was asked before. */
export default function AskPage() {
  const db = useDb();
  const { papers } = useLibrary();
  const toast = useToast();
  const list = useAsked();
  return (
    <Page narrow title="Ask" detail="Answers come from your own documents, with the page each part is from.">
      <AskForm label="Your question" primary />
      {!!list?.length && (
        <section className={styles.before} aria-labelledby="asked-before">
          <div className={styles.beforeHead}>
            <h2 id="asked-before">Asked before</h2>
            <Button size="sm" variant="quiet" onClick={() => void clearAsked(db).then(() => toast({ text: 'Questions cleared', undo: () => restoreAsked(db, list) }))}>Clear</Button>
          </div>
          <ul className={styles.list}>
            {list.map((a) => (
              <li key={a.id}>
                <ListRow
                  icon={IconAsk} title={a.question} detail={papers.find((p) => p.id === a.paperId)?.name}
                  link={(p) => <Link to={paths.ask(a.id)} {...p} />}
                  trail={<IconButton icon={IconDelete} label={`Remove ${a.question}`} onClick={() => void removeAsked(db, a.id).then(() => toast({ text: 'Question removed', undo: () => restoreAsked(db, [a]) }))} />}
                />
              </li>
            ))}
          </ul>
          <p className={styles.quiet}>Kept on this device only.</p>
        </section>
      )}
    </Page>
  );
}
