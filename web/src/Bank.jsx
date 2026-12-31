import { useCallback, useState } from 'react';
import { count, KINDS } from './format.js';
import { Ask, go, Loading, Problem, Title, useAction, useGuard, useLoad } from './ui.jsx';

export default function Bank({ ask }) {
  const { data: questions, error, reload } = useLoad(useCallback(() => ask('/teacher/questions'), [ask]));
  const [topic, setTopic] = useState('');
  if (!questions) return <Loading error={error} reload={reload} />;
  const topics = [...new Set(questions.map((q) => q.topic))].sort();
  const shown = questions.filter((q) => !topic || q.topic === topic);
  return (
    <>
      <div className="page-head"><Title>Question bank</Title><a className="button primary" href="#/bank/new">New question</a></div>
      <p>Write a question once and use it in any exam. Changing it here never changes an exam that is already published.</p>
      {topics.length > 1 && (
        <label className="narrow">Topic<select value={topic} onChange={(event) => setTopic(event.target.value)}><option value="">All topics</option>{topics.map((t) => <option key={t}>{t}</option>)}</select></label>
      )}
      <p className="small" role="status">{count(shown.length, 'question')}</p>
      <ul className="list">
        {shown.map((q) => <li key={q.id}><a href={`#/bank/${q.id}`}>{q.body.text}</a><span>{KINDS[q.kind]}</span><small>{q.topic}</small></li>)}
      </ul>
    </>
  );
}

const BLANK = {
  kind: 'single', topic: '', text: '', value: '', tolerance: '0', accepted: '', guide: '',
  options: Array.from({ length: 4 }, () => ({ text: '', correct: false })),
};
const toForm = ({ kind, topic, body }) => ({
  ...BLANK, kind, topic, text: body.text,
  ...(body.options && { options: body.options.map((o) => ({ text: o.text, correct: body.correct.includes(o.id) })) }),
  ...(kind === 'number' && { value: String(body.value), tolerance: String(body.tolerance) }),
  ...(kind === 'short' && { accepted: body.accepted.join('\n') }),
  ...(kind === 'written' && { guide: body.guide }),
});
function toRequest({ kind, topic, text, options, value, tolerance, accepted, guide }) {
  const base = { kind, topic, text };
  if (kind === 'number') return { ...base, value: Number(value), tolerance: Number(tolerance || 0) };
  if (kind === 'short') return { ...base, accepted: accepted.split('\n').map((line) => line.trim()).filter(Boolean) };
  if (kind === 'written') return { ...base, guide };
  return { ...base, options: options.filter((option) => option.text.trim() || option.correct) };
}

export function QuestionForm({ id, ask }) {
  const { data: questions, error, reload } = useLoad(useCallback(() => ask('/teacher/questions'), [ask]));
  if (!questions) return <Loading error={error} reload={reload} />;
  const question = questions.find((q) => q.id === id);
  if (id !== 'new' && !question) return <><Title>This question is gone</Title><p><a href="#/bank">Back to the question bank</a></p></>;
  return <Fields id={id} question={question} topics={[...new Set(questions.map((q) => q.topic))]} ask={ask} />;
}

function Fields({ id, question, topics, ask }) {
  const [start] = useState(() => (question ? toForm(question) : BLANK));
  const [form, setForm] = useState(start);
  const [deleting, setDeleting] = useState(false);
  const { run, busy, error } = useAction();
  useGuard(form !== start && !busy ? 'Leave without saving this question?' : '', { links: true });
  const isNew = id === 'new';
  const set = (part) => (event) => setForm({ ...form, [part]: event.target.value });
  const choice = form.kind === 'single' || form.kind === 'multi';
  const setOption = (index, change) => setForm({ ...form, options: form.options.map((option, i) => (i === index ? { ...option, ...change } : form.kind === 'single' && change.correct ? { ...option, correct: false } : option)) });
  const setKind = (event) => {
    const kind = event.target.value;
    const first = form.options.findIndex((o) => o.correct);
    setForm({ ...form, kind, options: kind === 'single' ? form.options.map((o, i) => ({ ...o, correct: i === first })) : form.options });
  };
  const save = (event) => {
    event.preventDefault();
    run(async () => {
      await ask(isNew ? '/teacher/questions' : `/teacher/questions/${id}`, { method: isNew ? 'POST' : 'PUT', body: toRequest(form) });
      go('bank');
    });
  };
  return (
    <form className="sheet stack" onSubmit={save}>
      <Title>{isNew ? 'New question' : 'Edit question'}</Title>
      <div className="fields">
        <label>Kind<select value={form.kind} onChange={setKind}>{Object.entries(KINDS).map(([kind, label]) => <option key={kind} value={kind}>{label}</option>)}</select></label>
        <label>Topic<input list="topics" required maxLength={60} value={form.topic} onChange={set('topic')} /></label>
        <datalist id="topics">{topics.map((topic) => <option key={topic} value={topic} />)}</datalist>
      </div>
      <label>Question<textarea rows={3} required maxLength={2000} value={form.text} onChange={set('text')} /></label>
      {choice && (
        <fieldset className="edit-options">
          <legend>Options. Mark the right {form.kind === 'single' ? 'one' : 'ones'}. Students see them in a random order.</legend>
          {form.options.map((option, i) => (
            <div key={i} className="edit-option">
              <input type={form.kind === 'single' ? 'radio' : 'checkbox'} name="correct" required={form.kind === 'single'} aria-label={`Option ${i + 1} is right`} checked={option.correct} onChange={(event) => setOption(i, { correct: event.target.checked })} />
              <input aria-label={`Option ${i + 1}`} maxLength={300} value={option.text} onChange={(event) => setOption(i, { text: event.target.value })} />
            </div>
          ))}
          {form.options.length < 6 && <button type="button" className="link" onClick={() => setForm({ ...form, options: [...form.options, { text: '', correct: false }] })}>Add an option</button>}
        </fieldset>
      )}
      {form.kind === 'number' && (
        <div className="fields">
          <label>Right number<input type="number" step="any" required value={form.value} onChange={set('value')} /></label>
          <label>May be off by<input type="number" step="any" min="0" required value={form.tolerance} onChange={set('tolerance')} /></label>
        </div>
      )}
      {form.kind === 'short' && <label>Accepted answers, one per line. Capital letters and extra spaces do not matter.<textarea rows={3} required value={form.accepted} onChange={set('accepted')} /></label>}
      {form.kind === 'written' && <label>Marking guide, if you want one. Students see it with their results.<textarea rows={3} maxLength={2000} value={form.guide} onChange={set('guide')} /></label>}
      <Problem>{error}</Problem>
      <div className="buttons">
        <a className="button" href="#/bank">Cancel</a>
        {!isNew && <button type="button" className="danger" onClick={() => setDeleting(true)}>Delete</button>}
        <button className="primary" aria-disabled={busy}>Save question</button>
      </div>
      {deleting && (
        <Ask title="Delete this question?" yes="Delete" danger onNo={() => setDeleting(false)} onYes={() => { setDeleting(false); run(async () => { await ask(`/teacher/questions/${id}`, { method: 'DELETE' }); go('bank'); }); }}>
          <p>It leaves your bank for good. Published exams keep their own copy.</p>
        </Ask>
      )}
    </form>
  );
}
