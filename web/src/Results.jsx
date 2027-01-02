import { useCallback, useState } from 'react';
import { resultsCsv } from './csv.js';
import { count, marks, span, stateOf, STATES, when } from './format.js';
import { Ask, Loading, Problem, Title, useAction, useLoad } from './ui.jsx';

const round = (n) => Math.round(n * 100) / 100;

function download(data) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([resultsCsv(data)], { type: 'text/csv' }));
  link.download = `${data.exam.title.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'exam'}-results.csv`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

export default function Results({ id, ask, onDraft }) {
  const { data, error, reload } = useLoad(useCallback(() => ask(`/teacher/exams/${id}/results`), [ask, id]), 10_000);
  const { run, busy, error: problem } = useAction();
  const [asking, setAsking] = useState('');
  const [copied, setCopied] = useState(false);
  if (!data) return <Loading error={error} reload={reload} />;
  const { exam, attempts, stats } = data;
  const state = stateOf(exam, new Date(data.now).getTime());
  const outOf = exam.questions.reduce((sum, q) => sum + q.marks, 0);
  const done = attempts.filter((a) => a.submittedAt);
  const toMark = attempts.reduce((sum, a) => sum + a.toMark, 0);
  const act = (name, after = reload) => { setAsking(''); return run(async () => { await ask(`/teacher/exams/${id}/${name}`, { method: 'POST' }); await after(); }); };
  const copy = () => navigator.clipboard.writeText(exam.code).then(() => setCopied(true), () => {});

  return (
    <div className="stack">
      <div className="page-head"><Title>{exam.title}</Title><span className={`state ${state}`}>{STATES[state]}</span></div>
      <Problem>{problem || error}</Problem>
      <div className="sheet exam-facts">
        <div>
          <p className="small">Code for students</p>
          <p className="code">{exam.code}</p>
          <button type="button" className="link" onClick={copy}>{copied ? 'Copied' : 'Copy code'}</button>
        </div>
        <dl className="facts">
          <div><dt>Opens</dt><dd>{when(exam.opensAt)}</dd></div>
          <div><dt>Closes</dt><dd>{when(exam.closesAt)}</dd></div>
          <div><dt>Time</dt><dd>{count(exam.minutes, 'minute')}</dd></div>
          <div><dt>Total</dt><dd>{marks(outOf)}</dd></div>
        </dl>
        <div className="buttons">
          {attempts.length === 0 && state !== 'closed' && state !== 'released' && <button type="button" aria-disabled={busy} onClick={() => act('unpublish', onDraft)}>Back to draft</button>}
          {state === 'open' && <button type="button" className="danger" onClick={() => setAsking('end')}>End exam now</button>}
          {toMark > 0 && <a className="button primary" href={`#/exam/${id}/marking`}>Mark {count(toMark, 'written answer')}</a>}
          {state === 'closed' && attempts.length > 0 && toMark === 0 && <button type="button" className="primary" aria-disabled={busy} onClick={() => setAsking('release')}>Send out results</button>}
        </div>
      </div>

      {attempts.length === 0 && <p className="sheet">{state === 'closed' ? 'Nobody took this exam.' : 'Nobody has started yet. This page updates by itself.'}</p>}
      {attempts.length > 0 && (
        <section className="sheet stack" aria-labelledby="papers">
          <div className="page-head">
            <h2 id="papers">Papers <small>{done.length ? `average ${round(done.reduce((sum, a) => sum + a.score, 0) / done.length)} of ${outOf}${toMark ? ' so far' : ''}` : ''}</small></h2>
            <button type="button" onClick={() => download(data)}>Download CSV</button>
          </div>
          <div className="scroll" role="region" aria-labelledby="papers" tabIndex={0}>
            <table>
              <thead><tr><th scope="col">Student</th><th scope="col">Score</th><th scope="col">Status</th><th scope="col">Left the page</th></tr></thead>
              <tbody>
                {attempts.map((a) => (
                  <tr key={a.id}>
                    <th scope="row">{a.submittedAt ? <a href={`#/paper/${a.id}`}>{a.name}</a> : a.name}{a.email && <small>{a.email}</small>}</th>
                    <td>{a.submittedAt ? round(a.score) : '–'}{a.toMark > 0 && <small>{a.toMark} to mark</small>}</td>
                    <td>{!a.submittedAt ? `Writing, ${a.answered} of ${exam.questions.length} answered` : a.endedBy === 'time' ? 'Time ran out' : 'Handed in'}</td>
                    <td>{a.timesAway ? `${count(a.timesAway, 'time')}, ${span(a.secondsAway)}` : 'No'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="small">Leaving the page can be a notification or a crash. It is a reason to ask, not proof of cheating. A second phone does not show up here at all.</p>
        </section>
      )}
      {stats.length > 0 && (
        <section className="sheet stack">
          <h2>How each question went</h2>
          <ol className="stats">
            {exam.questions.map((q) => {
              const s = stats.find((row) => row.id === q.id);
              const share = Math.max(0, Math.round(((s.average ?? 0) / q.marks) * 100));
              return (
                <li key={q.id}>
                  <p>{q.body.text}</p>
                  <div className="bar" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={share} aria-valuetext={`${share}%`} aria-label="Average share of the marks"><span style={{ transform: `scaleX(${share / 100})` }} /></div>
                  <small>{s.average === null ? 'Not marked yet' : `Average ${round(s.average)} of ${q.marks}. Full marks: ${s.full} of ${s.papers}.`}{s.blank > 0 && ` No answer: ${s.blank}.`}</small>
                </li>
              );
            })}
          </ol>
        </section>
      )}
      {asking === 'end' && (
        <Ask title="End this exam now?" yes="End exam" danger onYes={() => act('end')} onNo={() => setAsking('')}>
          <p>{count(attempts.length - done.length, 'student is', 'students are')} still writing. Their papers are collected as they are, and nobody else can start.</p>
        </Ask>
      )}
      {asking === 'release' && (
        <Ask title="Send out the results?" yes="Send out" onYes={() => act('release')} onNo={() => setAsking('')}>
          <p>Every student sees their marks and all right answers. This cannot be taken back.</p>
        </Ask>
      )}
    </div>
  );
}
