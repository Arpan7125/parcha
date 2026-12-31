import { useCallback } from 'react';
import Bank, { QuestionForm } from './Bank.jsx';
import ExamPage from './Exam.jsx';
import { count, stateOf, STATES, when } from './format.js';
import Marking from './Marking.jsx';
import PaperPage from './PaperPage.jsx';
import { Loading, Title, useLoad, useRoute } from './ui.jsx';

export default function Teacher({ ask }) {
  const [page, id, part] = useRoute();
  const inBank = page === 'bank';
  let content = <Exams ask={ask} />;
  if (inBank) content = id ? <QuestionForm key={id} id={id} ask={ask} /> : <Bank ask={ask} />;
  if (page === 'exam' && id) content = part === 'marking' ? <Marking key={id} id={id} ask={ask} /> : <ExamPage key={id} id={id} ask={ask} />;
  if (page === 'paper' && id) content = <PaperPage key={id} id={id} ask={ask} />;
  return (
    <>
      <nav className="tabs" aria-label="Main">
        <a href="#/" aria-current={inBank ? undefined : 'page'}>Exams</a>
        <a href="#/bank" aria-current={inBank ? 'page' : undefined}>Question bank</a>
      </nav>
      <main>{content}</main>
    </>
  );
}

function Exams({ ask }) {
  const { data: exams, error, reload } = useLoad(useCallback(() => ask('/teacher/exams'), [ask]), 15_000);
  if (!exams) return <Loading error={error} reload={reload} />;
  return (
    <>
      <div className="page-head"><Title>Exams</Title><a className="button primary" href="#/exam/new">New exam</a></div>
      {exams.length === 0 && <p>No exams yet. Add a few questions to your <a href="#/bank">question bank</a>, then make one.</p>}
      <ul className="list exams">
        {exams.map((exam) => {
          const state = stateOf(exam);
          return (
            <li key={exam.id}>
              <a href={`#/exam/${exam.id}`}>{exam.title}</a>
              <span className={`state ${state}`}>{STATES[state]}</span>
              <span>
                {state === 'draft' && count(exam.picks.length, 'question')}
                {state === 'planned' && `Opens ${when(exam.opensAt)}`}
                {state === 'open' && `${exam.started} started, ${exam.handedIn} handed in`}
                {(state === 'closed' || state === 'released') && `${count(exam.handedIn, 'paper')}`}
                {exam.toMark > 0 && <strong>, {count(exam.toMark, 'answer')} to mark</strong>}
              </span>
            </li>
          );
        })}
      </ul>
    </>
  );
}
