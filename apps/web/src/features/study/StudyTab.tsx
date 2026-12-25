import { usePaper } from '../papers/usePaper';
import { StudyHome } from './StudyHome';

export default function StudyTab() {
  const paper = usePaper();
  return <StudyHome key={paper.id} paper={paper} />;
}
