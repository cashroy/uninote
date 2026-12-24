import { IconPlan } from '@uninote/ui';
import { NotBuilt } from '../../app/NotBuilt';
import { Page } from '../../app/Page';

export default function PlanPage() {
  return (
    <Page title="Plan">
      <NotBuilt icon={IconPlan} title="Your plan">
        Assignments, tests, classes and to-dos will be here, as a list, a week and a month.
      </NotBuilt>
    </Page>
  );
}
