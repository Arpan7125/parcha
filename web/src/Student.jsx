import { useCallback, useEffect, useState } from 'react';
import { clock, count, marks, when } from './format.js';
import Marked from './Marked.jsx';
import { go, Loading, Problem, Title, useAction, useLoad, useRoute } from './ui.jsx';
import Writing from './Writing.jsx';

export default function Student({ ask, demoCode }) {
  const [page, id] = useRoute();
  if (page === 'exam' && id) return <Lobby key={id} code={id} ask={ask} />;
  if (page === 'paper' && id) return <Paper key={id} id={id} ask={ask} />;
  return <Home ask={ask} demoCode={demoCode} />;
}

function Home({ ask, demoCode }) {
  const { data: papers, error, reload } = useLoad(useCallback(() => ask('/student/papers'), [ask]));
  const [code, setCode] = useState('');
  if (!papers) return <main><Loading error={error} reload={reload} /></main>;
  const showDemo = demoCode && !papers.some((paper) => paper.code === demoCode);
  return (
    <main>
      <Title>Your exams</Title>
      <form className="sheet code-form" onSubmit={(event) => { event.preventDefault(); go(`exam/${encodeURIComponent(code.trim())}`); }}>
        <label htmlFor="code">Exam code from your teacher</label>
        <div className="row">
          <input id="code" className="code-input" required autoComplete="off" autoCapitalize="characters" spellCheck={false} maxLength={12} value={code} onChange={(event) => setCode(event.target.value)} />
          <button className="primary">Find exam</button>
        </div>
        {showDemo && <p>An exam is open in your sample class. <a href={`#/exam/${demoCode}`}>Go to the quick quiz</a></p>}
      </form>
      <h2>Taken so far</h2>
      {papers.length === 0 && <p>Nothing yet. An exam shows up here once you start it.</p>}
      <ul className="list">
        {papers.map((paper) => (
          <li key={paper.id}>
            <a href={`#/paper/${paper.id}`}>{paper.title}</a>
            <span>{!paper.submittedAt ? <strong>Still running: go back to it</strong> : paper.releasedAt ? <strong>{Math.round(paper.score * 100) / 100} of {marks(paper.outOf)}</strong> : 'Handed in, results are not out yet'}</span>
            <small>{when(paper.startedAt)}</small>
          </li>
        ))}
      </ul>
    </main>
  );
}

function Lobby({ code, ask }) {
  const { data: exam, error, reload } = useLoad(useCallback(() => ask('/student/look-up', { body: { code } }), [ask, code]));
  const { run, busy, error: problem } = useAction();
  const wait = exam ? new Date(exam.opensAt) - new Date(exam.now) : 0;
  useEffect(() => {
    if (wait <= 0) return undefined;
    const timer = setTimeout(reload, Math.min(wait + 200, 60_000));
    return () => clearTimeout(timer);
  }, [exam, wait, reload]);
  if (!exam) {
    return (
      <main className="stack">
        <Title>Find an exam</Title>
        {error ? <><Problem>{error}</Problem><p><a href="#/">Try another code</a></p></> : <Loading />}
      </main>
    );
  }
  const now = new Date(exam.now);
  const state = now < new Date(exam.opensAt) ? 'early' : now >= new Date(exam.closesAt) ? 'late' : 'open';
  const minutesLeft = Math.floor((new Date(exam.closesAt) - now) / 60_000);
  const start = () => run(async () => go(`paper/${(await ask('/student/start', { body: { code } })).id}`));
  return (
    <main>
      <div className="sheet margin stack">
        <Title>{exam.title}</Title>
        <p>{exam.teacher}</p>
        <dl className="facts">
          <div><dt>Time</dt><dd>{count(exam.minutes, 'minute')}</dd></div>
          <div><dt>Questions</dt><dd>{exam.questions}</dd></div>
          <div><dt>Total</dt><dd>{marks(exam.outOf)}</dd></div>
          <div><dt>Closes</dt><dd>{when(exam.closesAt)}</dd></div>
        </dl>
        {exam.instructions && <p className="given">{exam.instructions}</p>}
        <ul className="rules">
          <li>You have one try. The clock starts when you press Start and does not stop, even if you close the page.</li>
          <li>Answers are saved as you give them. When the time is up, your paper is handed in for you.</li>
          {exam.maxPenalty > 0 && <li>Some wrong answers cost up to {marks(exam.maxPenalty)}. Leaving a question empty costs nothing.</li>}
          <li>If you leave the exam page, your teacher sees when and for how long.</li>
        </ul>
        <Problem>{problem || error}</Problem>
        {exam.attemptId
          ? <p><a className="button primary" href={`#/paper/${exam.attemptId}`}>Go to your paper</a></p>
          : state === 'early' ? <><p className="notice">Opens {when(exam.opensAt)}. The Start button appears here by itself.</p><button type="button" onClick={reload}>Check again</button></>
            : state === 'late' ? <p className="notice">This exam has closed.</p>
              : (
                <>
                  {minutesLeft < exam.minutes && <p className="notice">The exam closes in {clock(new Date(exam.closesAt) - now)}, so you get less than the full time.</p>}
                  <button type="button" className="primary big" aria-disabled={busy} onClick={start}>Start the exam</button>
                </>
              )}
      </div>
    </main>
  );
}

function Paper({ id, ask }) {
  const { data: paper, error, reload } = useLoad(useCallback(() => ask(`/student/papers/${id}`), [ask, id]));
  const [lost, setLost] = useState(null); // numbers of the questions whose last answer came too late, once handed in
  if (lost) return <Result id={id} ask={ask} lost={lost} />;
  if (!paper) return <main><Loading error={error} reload={reload} /></main>;
  if (paper.handedIn) return <Result id={id} ask={ask} />;
  return <Writing paper={paper} ask={ask} onDone={setLost} />;
}

function Result({ id, ask, lost = [] }) {
  const { data: result, error, reload } = useLoad(useCallback(() => ask(`/student/papers/${id}/result`), [ask, id]));
  const late = lost.length > 0 && (
    <p className="error" role="alert"><strong>Your last change to question {lost.join(', ')} came too late and was not saved.</strong> What was saved before that counts. Tell your teacher if the connection was the reason.</p>
  );
  if (!result) return <main><p role="status"><strong>Your paper is handed in.</strong></p>{late}<Loading error={error} reload={reload} /></main>;
  const sum = (part) => result.questions.reduce((total, q) => total + q[part], 0);
  return (
    <main>
      <div className="sheet margin stack">
        <Title>{result.title}</Title>
        <p>{result.endedBy === 'time' ? 'Collected when the time was up,' : 'Handed in'} {when(result.submittedAt)}.</p>
        {late}
        <Problem>{error}</Problem>
        {result.questions
          ? <><p className="score">{Math.round(sum('marks') * 100) / 100}<small> of {marks(sum('outOf'))}</small></p><Marked questions={result.questions} /></>
          : <><p className="notice">Your paper is in. You will see your marks and the right answers here once your teacher sends out the results.</p><button type="button" onClick={reload}>Check again</button></>}
        <p><a href="#/">Back to your exams</a></p>
      </div>
    </main>
  );
}
