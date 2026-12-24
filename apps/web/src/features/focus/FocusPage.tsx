import { IconTime } from '@uninote/ui';
import { NotBuilt } from '../../app/NotBuilt';
import { Page } from '../../app/Page';

export default function FocusPage() {
  return (
    <Page title="Focus">
      <NotBuilt icon={IconTime} title="Focus timer">
        It will time a study session and add it to a paper.
      </NotBuilt>
    </Page>
  );
}
