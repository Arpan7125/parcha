import { useCallback, useState } from 'react';
import { count, fromField, KINDS, marks, stateOf, toField } from './format.js';
import Results from './Results.jsx';
import { Ask, go, Loading, Problem, Title, useAction, useLoad } from './ui.jsx';

const HOUR = 3_600_000;
const nextHour = (add) => toField(Math.ceil(Date.now() / HOUR) * HOUR + add * HOUR);

export default function ExamPage({ id, ask }) {
  const isNew = id === 'new';
  const { data, error, reload } = useLoad(useCallback(async () => {
    const [exam, questions] = await Promise.all([isNew ? null : ask(`/teacher/exams/${id}`), ask('/teacher/questions')]);
    return { exam, questions };
  }, [ask, id, isNew]));
  if (!data) return <Loading error={error} reload={reload} />;
  if (data.exam && stateOf(data.exam) !== 'draft') return <Results id={id} ask={ask} onDraft={reload} />;
  return <Draft exam={data.exam} bank={data.questions} ask={ask} reload={reload} />;
}

function startOf(exam, bank) {
  if (!exam) return { title: '', instructions: '', minutes: '30', opens: nextHour(0), closes: nextHour(2), picks: [] };
  return {
    title: exam.title, instructions: exam.instructions, minutes: String(exam.minutes), opens: toField(exam.opensAt), closes: toField(exam.closesAt),
    picks: exam.picks.filter((pick) => bank.some((q) => q.id === pick.questionId)).map((pick) => ({ ...pick, marks: String(pick.marks), penalty: String(pick.penalty) })),
  };
}

function Draft({ exam, bank, ask, reload }) {
  const [form, setForm] = useState(() => startOf(exam, bank));
  const [asking, setAsking] = useState('');
  const [saved, setSaved] = useState(false);
  const { run, busy, error } = useAction();
  const change = (next) => { setSaved(false); setForm({ ...form, ...next }); };
  const set = (part) => (event) => change({ [part]: event.target.value });
  const setPick = (index, next) => change({ picks: form.picks.map((pick, i) => (i === index ? { ...pick, ...next } : pick)) });
  const move = (index, by) => {
    const picks = [...form.picks];
    [picks[index], picks[index + by]] = [picks[index + by], picks[index]];
    change({ picks });
  };
  const total = form.picks.reduce((sum, pick) => sum + (Number(pick.marks) || 0), 0);
  const rest = bank.filter((q) => !form.picks.some((pick) => pick.questionId === q.id));

  async function store() {
    const body = {
      title: form.title, instructions: form.instructions, minutes: Number(form.minutes), opensAt: fromField(form.opens), closesAt: fromField(form.closes),
      picks: form.picks.map((pick) => ({ questionId: pick.questionId, marks: Number(pick.marks), penalty: Number(pick.penalty || 0) })),
    };
    if (exam) { await ask(`/teacher/exams/${exam.id}`, { method: 'PUT', body }); return exam.id; }
    return (await ask('/teacher/exams', { body })).id;
  }
  const save = (event) => {
    event.preventDefault();
    const publishing = event.nativeEvent.submitter?.value === 'publish';
    if (publishing) return setAsking('publish');
    return run(async () => {
      const id = await store();
      if (exam) setSaved(true);
      else go(`exam/${id}`);
    });
  };
  const publish = () => {
    setAsking('');
    run(async () => {
      const id = await store();
      try {
        await ask(`/teacher/exams/${id}/publish`, { method: 'POST' });
      } finally {
        if (exam) reload();
        else go(`exam/${id}`);
      }
    });
  };

  return (
    <form className="stack" onSubmit={save}>
      <div className="page-head"><Title>{exam ? 'Edit draft' : 'New exam'}</Title></div>
      <div className="sheet stack">
        <label>Title<input required maxLength={120} value={form.title} onChange={set('title')} /></label>
        <label>Instructions for students, if any<textarea rows={2} maxLength={2000} value={form.instructions} onChange={set('instructions')} /></label>
        <div className="fields">
          <label>Opens<input type="datetime-local" required value={form.opens} onChange={set('opens')} /></label>
          <label>Closes<input type="datetime-local" required value={form.closes} onChange={set('closes')} /></label>
          <label>Minutes per student<input type="number" required min="1" max="600" step="1" value={form.minutes} onChange={set('minutes')} /></label>
        </div>
        <p className="small">Students can start any time between opening and closing. Whoever starts late still has to finish by the closing time.</p>
      </div>
      <div className="sheet stack">
        <h2>Questions <small>{count(form.picks.length, 'question')}, {marks(total)}</small></h2>
        {form.picks.length === 0 && <p>Add questions from your bank below.</p>}
        <ol className="picks">
          {form.picks.map((pick, i) => {
            const question = bank.find((q) => q.id === pick.questionId);
            const name = `question ${i + 1}`;
            return (
              <li key={pick.questionId}>
                <p>{question.body.text} <small>{KINDS[question.kind]}</small></p>
                <div className="pick-tools">
                  <label>Marks<input type="number" required min="0.25" max="100" step="0.25" value={pick.marks} onChange={(event) => setPick(i, { marks: event.target.value })} /></label>
                  {question.kind !== 'written' && <label>Lost if wrong<input type="number" required min="0" max="100" step="0.25" value={pick.penalty} onChange={(event) => setPick(i, { penalty: event.target.value })} /></label>}
                  <button type="button" disabled={i === 0} aria-label={`Move ${name} up`} onClick={() => move(i, -1)}>↑</button>
                  <button type="button" disabled={i === form.picks.length - 1} aria-label={`Move ${name} down`} onClick={() => move(i, 1)}>↓</button>
                  <button type="button" aria-label={`Remove ${name}`} onClick={() => change({ picks: form.picks.filter((_, j) => j !== i) })}>Remove</button>
                </div>
              </li>
            );
          })}
        </ol>
        <h3>From your bank</h3>
        {rest.length === 0 && <p>{bank.length ? 'Every question is in this exam.' : <>Your bank is empty. <a href="#/bank/new">Write a question</a></>}</p>}
        <ul className="list bank-list">
          {rest.map((q) => (
            <li key={q.id}>
              <span>{q.body.text} <small>{q.topic}, {KINDS[q.kind].toLowerCase()}</small></span>
              <button type="button" onClick={() => change({ picks: [...form.picks, { questionId: q.id, marks: '1', penalty: '0' }] })}>Add<span className="hidden"> {q.body.text}</span></button>
            </li>
          ))}
        </ul>
      </div>
      <Problem>{error}</Problem>
      <p role="status" className="small">{saved && 'Draft saved.'}</p>
      <div className="buttons">
        <a className="button" href="#/">{exam ? 'Back to exams' : 'Cancel'}</a>
        {exam && <button type="button" className="danger" onClick={() => setAsking('delete')}>Delete draft</button>}
        <button value="save" aria-disabled={busy}>Save draft</button>
        <button value="publish" className="primary" aria-disabled={busy}>Publish</button>
      </div>
      {asking === 'publish' && (
        <Ask title="Publish this exam?" yes="Publish" onYes={publish} onNo={() => setAsking('')}>
          <p>You get a code to share. You can still take it back to a draft until the first student starts.</p>
        </Ask>
      )}
      {asking === 'delete' && (
        <Ask title="Delete this draft?" yes="Delete" danger onNo={() => setAsking('')} onYes={() => { setAsking(''); run(async () => { await ask(`/teacher/exams/${exam.id}`, { method: 'DELETE' }); go(''); }); }}>
          <p>The questions stay in your bank.</p>
        </Ask>
      )}
    </form>
  );
}
