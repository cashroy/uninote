import { IconStudy } from '@uninote/ui';
import { NotBuilt } from '../../app/NotBuilt';
import { Page } from '../../app/Page';

export default function StudyPage() {
  return (
    <Page title="Study">
      <NotBuilt icon={IconStudy} title="Study">
        Cards that are due and quizzes from every paper will be here.
      </NotBuilt>
    </Page>
  );
}
