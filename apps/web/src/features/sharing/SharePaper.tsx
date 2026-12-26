import type { Paper } from '@uninote/core';
import { useState } from 'react';
import { useLive } from '../../data';
import { gatherPaper } from './gather';
import { ShareDialog } from './ShareDialog';
import styles from './sharing.module.css';

export default function SharePaper({ paper, onClose }: { paper: Paper; onClose: () => void }) {
  const [work, setWork] = useState(true);
  // Off at first: which classes someone goes to says where they are and when.
  const [classes, setClasses] = useState(false);
  const gathered = useLive((db) => gatherPaper(db, paper, { work, classes }), [paper, work, classes]);
  return (
    <ShareDialog
      sourceId={paper.id} gathered={gathered ?? null} onClose={onClose}
      never="Your notes, files, marks, target grade and to-dos are never shared."
      options={
        <fieldset className={styles.options}>
          <legend className="u-hidden">What to include</legend>
          <label><input type="checkbox" checked={work} onChange={(e) => setWork(e.target.checked)} /><span>Tests and assignments</span></label>
          <label><input type="checkbox" checked={classes} onChange={(e) => setClasses(e.target.checked)} /><span>Class times and rooms<small>These show where you are and when, so only add them for people you know.</small></span></label>
        </fieldset>
      }
    />
  );
}
