import { buttonClass, EmptyState, IconPapers } from '@uninote/ui';
import { Link } from 'react-router';
import { Page } from '../../app/Page';
import { paths } from '../../app/paths';
import { useLibrary, useWords } from '../../data';
import { StudyHome } from './StudyHome';

export default function StudyPage() {
  const { papers } = useLibrary();
  const { one, many } = useWords();
  return (
    <Page narrow title="Study">
      {papers.length ? <StudyHome /> : (
        <EmptyState icon={IconPapers} title={`Add your ${many} first`} action={<Link to={paths.today} className={buttonClass({ variant: 'primary' })}>Go to Today</Link>}>
          Cards and questions belong to a {one}, so they are easy to find before its tests.
        </EmptyState>
      )}
    </Page>
  );
}
