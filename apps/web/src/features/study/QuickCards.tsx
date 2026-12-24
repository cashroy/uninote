import { TextArea } from '@uninote/ui';
import { MarkdownView } from '../notes/MarkdownView';
import type { QuickRead } from './readCards';
import styles from './study.module.css';
import { plural } from './useStudy';

/** The box for quick entry, and what was understood from it. */
export function QuickCards({ text, onChange, read, error, startHere, optional }: {
  text: string; onChange: (text: string) => void; read: QuickRead; error: string | null; startHere?: boolean; optional?: boolean;
}) {
  const { cards, left } = read;
  return (
    <>
      <TextArea
        label={optional ? 'Cards (optional)' : 'Cards'} rows={7} value={text} error={error} {...(startHere ? { 'data-autofocus': true } : {})}
        placeholder={'mitosis :: division into two identical cells\nslope of $x^2$ :: $2x$'}
        hint="One card on each line, with :: between front and back. You can also paste two columns from a spreadsheet, or lines that start with Q: and A:"
        onChange={(e) => onChange(e.target.value)}
      />
      <p role="status" className={styles.quiet}>
        {cards.length > 0 && `${plural(cards.length, 'card')} so far.`}
        {left.length > 0 && ` ${plural(left.length, 'line')} left out, with no back yet: ${left[0]!.slice(0, 60)}${left.length > 1 || left[0]!.length > 60 ? '…' : ''}`}
      </p>
      {cards.length > 0 && (
        <ul className={styles.quick} aria-label="Cards so far">
          {cards.slice(-4).map((c, i) => <li key={`${i}${c.front}${c.back}`}><MarkdownView body={c.front} /><MarkdownView body={c.back} /></li>)}
        </ul>
      )}
    </>
  );
}
