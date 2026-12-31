import { useCallback } from 'react';
import { marks, span, when } from './format.js';
import Marked from './Marked.jsx';
import { Loading, Problem, Title, useAction, useLoad } from './ui.jsx';

export default function PaperPage({ id, ask }) {
  const { data: paper, error, reload } = useLoad(useCallback(() => ask(`/teacher/papers/${id}`), [ask, id]));
  const { run, busy, error: problem } = useAction();
  if (!paper) return <Loading error={error} reload={reload} />;
  const sum = (part) => Math.round(paper.questions.reduce((total, q) => total + (q[part] ?? 0), 0) * 100) / 100;
  const save = (question, value) => run(async () => { await ask(`/teacher/papers/${id}/marks/${question}`, { method: 'PUT', body: { marks: value } }); await reload(); });
  return (
    <div className="sheet margin stack">
      <Title>{paper.name}</Title>
      <p><a href={`#/exam/${paper.examId}`}>{paper.title}</a>. {paper.endedBy === 'time' ? 'Collected when the time was up,' : 'Handed in'} {when(paper.submittedAt)}.</p>
      <p className="score">{sum('marks')}<small> of {marks(sum('outOf'))}</small></p>
      {paper.releasedAt && <p className="notice">The results are out. A change to the marks shows for the student right away.</p>}
      {paper.absences.length > 0 && (
        <details>
          <summary>Left the page {paper.absences.length === 1 ? 'once' : `${paper.absences.length} times`}</summary>
          <ul>{paper.absences.map((a) => <li key={a.leftAt}>{new Date(a.leftAt).toLocaleTimeString('en-IN')}, for {span(Math.round((new Date(a.backAt) - new Date(a.leftAt)) / 1000))}</li>)}</ul>
        </details>
      )}
      <Problem>{problem}</Problem>
      <Marked questions={paper.questions} onMarks={save} busy={busy} />
    </div>
  );
}
