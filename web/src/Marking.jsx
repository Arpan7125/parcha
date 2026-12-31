import { useCallback } from 'react';
import { count } from './format.js';
import { SetMarks } from './Marked.jsx';
import { Loading, Problem, Title, useAction, useLoad } from './ui.jsx';

export default function Marking({ id, ask }) {
  const { data: answers, error, reload } = useLoad(useCallback(() => ask(`/teacher/exams/${id}/marking`), [ask, id]));
  const { run, busy, error: problem } = useAction();
  if (!answers) return <Loading error={error} reload={reload} />;
  const left = answers.filter((a) => a.marks === null).length;
  const questions = [...new Set(answers.map((a) => a.questionId))].map((q) => answers.filter((a) => a.questionId === q));
  return (
    <div className="stack">
      <Title>Mark written answers</Title>
      <p>Names are hidden here, so the marks are for the answer and not the person.</p>
      <p role="status"><strong>{left ? `${count(left, 'answer')} left to mark` : 'All answers are marked.'}</strong></p>
      <p><a href={`#/exam/${id}`}>Back to the exam</a></p>
      <Problem>{problem}</Problem>
      {questions.map((list) => (
        <section key={list[0].questionId} className="sheet stack">
          <h2 className="question-text">{list[0].body.text}</h2>
          {list[0].body.guide && <p className="notice given">{list[0].body.guide}</p>}
          <ol className="to-mark">
            {list.map((a, i) => (
              <li key={a.attemptId} className={a.marks === null ? 'open' : ''}>
                <p className="given">{a.response}</p>
                <SetMarks key={a.marks} value={a.marks} min={0} max={a.outOf} busy={busy} label={`Marks for answer ${i + 1}`}
                  onSave={(marks) => run(async () => { await ask(`/teacher/papers/${a.attemptId}/marks/${a.questionId}`, { method: 'PUT', body: { marks } }); await reload(); })} />
              </li>
            ))}
          </ol>
        </section>
      ))}
    </div>
  );
}
