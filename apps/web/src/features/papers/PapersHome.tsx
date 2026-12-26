import { Navigate } from 'react-router';
import { paths } from '../../app/paths';
import { useLibrary } from '../../data';
import { lastPaper } from './last';

/** The Papers tab: straight to the last paper, or the list when there is none. */
export default function PapersHome() {
  const { papers } = useLibrary();
  const last = lastPaper();
  const paper = papers.find((p) => p.id === last) ?? papers[0];
  return <Navigate to={paper ? paths.paper(paper.id) : paths.allPapers} replace />;
}
