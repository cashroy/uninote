import { daysBetween } from '@uninote/core';
import { covered, LONGEST, planPrep } from '@uninote/core/study';
import { IconLayers, IconStudy, ListRow } from '@uninote/ui';
import { Link } from 'react-router';
import { paths } from '../../app/paths';
import { usePlanClock } from '../plan/clock';
import today from '../today/today.module.css';
import { dueDetail } from './DeckView';
import { prepTopics } from './prep';
import { comingTests, whenWords } from './StudyHome';
import { dueIn, plural, useStudy } from './useStudy';

/** What is due, and the next test to get ready for. Nothing for someone who does not use cards or tests. */
export default function TodaySection() {
  const study = useStudy();
  const clock = usePlanClock(60_000);
  if (!study) return null;
  const { due, fresh, unseen } = dueIn(study.cards, study.freshLeft);
  const test = comingTests(study.tests, clock.today).find((t) => t.paperId && t.dueDate && t.dueDate > clock.today && daysBetween(clock.today, t.dueDate) <= LONGEST);
  if (!due && !fresh && !test) return null;
  let what = '';
  if (test) {
    const topics = covered(study, test.coverage, clock.now, clock.zone);
    const day = planPrep(prepTopics(test, topics), clock.today, test.dueDate!)[0];
    const next = day?.topics.find((t) => !t.done);
    what = !topics.length ? 'Choose what it covers' : next ? `Go over ${topics.find((t) => t.id === next.id)!.title}` : day?.timed ? 'Practise under time' : day?.last ? 'Go over what went wrong' : 'Today is done';
  }
  return (
    <section className={today.section} aria-labelledby="study-title">
      <div className={today.head}><h2 id="study-title">Study</h2><Link to={paths.study}>Open study</Link></div>
      <ul className={today.rows}>
        {due + fresh > 0 && <li><ListRow icon={IconLayers} title={`${plural(due + fresh, 'card')} to go over`} detail={dueDetail(due, fresh, unseen)} link={(p) => <Link to={paths.studyCards()} {...p} />} /></li>}
        {test && <li><ListRow icon={IconStudy} title={`Get ready for ${test.title}`} detail={`${whenWords(test.dueDate!, clock)} · ${what}`} link={(p) => <Link to={paths.testPrep(test.id)} {...p} />} /></li>}
      </ul>
    </section>
  );
}
