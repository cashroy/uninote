import { termMoment } from '@uninote/core';
import { Button, EmptyState, IconPapers, ListRow, PaperDot } from '@uninote/ui';
import { useState } from 'react';
import { Link } from 'react-router';
import { Page } from '../../app/Page';
import { paths } from '../../app/paths';
import { useDates, useLibrary, useWords } from '../../data';
import { PaperDialog } from '../papers/PaperDialog';
import { InstallHint } from './InstallHint';

export default function TodayPage() {
  const { papers, term } = useLibrary();
  const { one, many, Many } = useWords();
  const { today, date } = useDates();
  const [adding, setAdding] = useState(false);
  const moment = term && termMoment(term, today);
  const when = moment?.state === 'teaching' ? `Week ${moment.week}` : moment?.state === 'break' ? moment.label : '';
  return (
    <Page narrow title="Today" detail={[date(today, { weekday: true }), when].filter(Boolean).join(' · ')}>
      <InstallHint />
      {papers.length ? (
        <section>
          <h2>{Many}</h2>
          <ul style={{ margin: '8px -12px 0' }}>
            {papers.map((p) => (
              <li key={p.id}>
                <ListRow title={p.name} detail={p.title} lead={<PaperDot colour={p.colour} />} link={(props) => <Link to={paths.paper(p.id)} {...props} />} />
              </li>
            ))}
          </ul>
          <p style={{ marginTop: 24, color: 'var(--ink-2)' }}>What is due and today’s classes will show here. Not built yet.</p>
        </section>
      ) : (
        <EmptyState icon={IconPapers} title={`Add your ${many}`} action={<Button variant="primary" onClick={() => setAdding(true)}>Add a {one}</Button>}>
          Each {one} gets its own space for files, notes and study, week by week.
        </EmptyState>
      )}
      <PaperDialog open={adding} onClose={() => setAdding(false)} />
    </Page>
  );
}
