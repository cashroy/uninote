import { Button, EmptyState, IconBack } from '@uninote/ui';
import { useNavigate, useParams } from 'react-router';
import { NotFound } from '../../app/ErrorPage';
import { ITEM_VIEWS } from '../../app/features';
import { Loaded } from '../../app/lazy';
import { Page } from '../../app/Page';
import { paths } from '../../app/paths';
import { useLive } from '../../data';
import { itemIcon, itemLabel } from '../papers/kinds';

export default function ItemPage() {
  const { itemId = '' } = useParams();
  const navigate = useNavigate();
  const found = useLive(async (db) => {
    const item = await db.items.get(itemId);
    return { item, paper: item && (await db.papers.get(item.paperId)) };
  }, [itemId]);
  if (!found) return null;
  const { item, paper } = found;
  if (!item) return <NotFound />;
  const view = ITEM_VIEWS.find((v) => v.appliesTo(item));
  if (view) return <Loaded key={item.id} load={view.load} props={{ item }} />;
  return (
    <Page
      title={item.title} detail={[paper?.name, itemLabel(item), item.week && `Week ${item.week}`].filter(Boolean).join(' · ')}
      actions={<Button icon={IconBack} onClick={() => void navigate(paper ? paths.paper(paper.id) : paths.today)}>Back to {paper?.name ?? 'Today'}</Button>}
    >
      <EmptyState icon={itemIcon(item)} title="This cannot be opened yet">
        Not built yet. Documents, notes and recordings will open here in the full window.
      </EmptyState>
    </Page>
  );
}
