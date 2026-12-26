import type { Recording, TranscriptSegment } from '@uninote/core';
import { Button, cx, TextArea, useToast } from '@uninote/ui';
import { memo, useCallback, useState } from 'react';
import { useDb } from '../../data';
import { clockText } from '../search/place';
import styles from './recorder.module.css';
import { correct } from './transcript';

/** What was said, a sentence a line. Pressing a line plays from there, or opens it to correct. */
export function Transcript({ recording, lines, active, found, fixing, onPick }: {
  /** Leave out while it is still being written: then nothing can be corrected. */
  recording?: Recording | undefined;
  lines: readonly TranscriptSegment[];
  active: number;
  /** The line that a link pointed at. */
  found: number;
  fixing: boolean;
  onPick: (line: TranscriptSegment) => void;
}) {
  const db = useDb();
  const toast = useToast();
  const [open, setOpen] = useState<number | null>(null);
  const pick = useCallback((i: number, line: TranscriptSegment) => (fixing ? setOpen(i) : onPick(line)), [fixing, onPick]);
  return (
    <ol className={styles.lines} aria-label="Transcript">
      {lines.map((line, i) => (
        fixing && open === i && recording ? (
          <li key={i}>
            <Fix
              line={line} original={recording.transcript[i]!.text}
              onDone={(text) => {
                setOpen(null);
                if (text !== null && text.trim() !== line.text) {
                  void correct(db, recording, i, text.trim() === recording.transcript[i]!.text ? null : text)
                    .then((undo) => toast({ text: text.trim() ? 'Line corrected' : 'Line removed', undo }));
                }
              }}
            />
          </li>
        ) : line.text || fixing ? <Line key={i} i={i} line={line} active={active === i} found={found === i} fixing={fixing} onPick={pick} /> : null
      ))}
    </ol>
  );
}

/** Kept as it is while others change, because a long lecture has thousands. */
const Line = memo(function Line({ i, line, active, found, fixing, onPick }: { i: number; line: TranscriptSegment; active: boolean; found: boolean; fixing: boolean; onPick: (i: number, line: TranscriptSegment) => void }) {
  return (
    <li className={cx(styles.line, active && styles.active, found && styles.found)} data-line={i}>
      <button type="button" aria-current={active || undefined} onClick={() => onPick(i, line)}>
        <span className={styles.time}><span className="u-hidden">{fixing ? 'Correct the line at ' : 'Play from '}</span>{clockText(line.start)}</span>
        <span>{line.text || 'Removed'}</span>
      </button>
    </li>
  );
});

function Fix({ line, original, onDone }: { line: TranscriptSegment; original: string; onDone: (text: string | null) => void }) {
  const [text, setText] = useState(line.text);
  return (
    <form
      className={styles.fix}
      onSubmit={(e) => {
        e.preventDefault();
        onDone(text);
      }}
    >
      <TextArea
        label={`What was said at ${clockText(line.start)}`} rows={3} value={text} onChange={(e) => setText(e.target.value.replace(/\n/g, ' '))}
        // The student has just pressed this line to write in it.
        // eslint-disable-next-line jsx-a11y/no-autofocus
        autoFocus
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return;
          if (e.key === 'Enter') {
            e.preventDefault();
            onDone(text);
          } else if (e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            onDone(null);
          }
        }}
      />
      <div className={styles.buttons}>
        <Button type="submit" size="sm">Save</Button>
        <Button size="sm" variant="quiet" onClick={() => onDone(null)}>Cancel</Button>
        {original !== line.text && <Button size="sm" variant="quiet" onClick={() => onDone(original)}>Put back what was heard</Button>}
      </div>
    </form>
  );
}
