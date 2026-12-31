import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError } from './api.js';
import { clock, count, marks } from './format.js';
import { Ask, usePageFocus } from './ui.jsx';

const letter = (i) => String.fromCharCode(65 + i);
const isEmpty = (response) => response === null || (typeof response === 'string' && !response.trim());
const RETRY_MS = 3000;

/** Sends answers one after the other, newest version of each, and keeps trying while the connection is down. */
function useSaver({ send, onSaved, onOver }) {
  const waiting = useRef(new Map());
  const running = useRef(null);
  const timer = useRef(null);
  const [status, setStatus] = useState('saved');

  const flush = useCallback(() => {
    clearTimeout(timer.current);
    running.current ??= (async () => {
      while (waiting.current.size) {
        const [[id, response]] = waiting.current;
        setStatus((old) => (old === 'offline' ? old : 'saving'));
        try {
          const reply = await send(id, response);
          // A newer answer may have been given meanwhile. Then this one stays in the list.
          if (waiting.current.get(id) === response) waiting.current.delete(id);
          setStatus('saving');
          onSaved(reply);
        } catch (error) {
          if (error instanceof ApiError && error.status === 409) {
            waiting.current.clear();
            onOver();
          } else if (error instanceof ApiError && error.status === 400) {
            waiting.current.delete(id);
          } else {
            setStatus('offline');
            timer.current = setTimeout(() => flush(), RETRY_MS);
            return false;
          }
        }
      }
      setStatus('saved');
      return true;
    })().finally(() => { running.current = null; });
    return running.current;
  }, [send, onSaved, onOver]);

  const add = useCallback((id, response, delay = 0) => {
    waiting.current.set(id, response);
    setStatus((old) => (old === 'offline' ? old : 'saving'));
    clearTimeout(timer.current);
    timer.current = setTimeout(flush, delay);
  }, [flush]);

  useEffect(() => {
    const warn = (event) => { if (waiting.current.size) event.preventDefault(); };
    window.addEventListener('beforeunload', warn);
    window.addEventListener('online', flush);
    return () => {
      window.removeEventListener('beforeunload', warn);
      window.removeEventListener('online', flush);
      flush();
    };
  }, [flush]);
  return { add, flush, status };
}

/** Tells the server when the student leaves this page and comes back. */
function useAbsence(report) {
  useEffect(() => {
    let away = false;
    let line = Promise.resolve();
    const change = (next) => {
      if (next === away) return;
      away = next;
      line = line.then(() => report(next));
    };
    const leave = () => change(true);
    const back = () => { if (!document.hidden) change(false); };
    const visibility = () => (document.hidden ? leave() : back());
    document.addEventListener('visibilitychange', visibility);
    window.addEventListener('blur', leave);
    window.addEventListener('focus', back);
    return () => {
      document.removeEventListener('visibilitychange', visibility);
      window.removeEventListener('blur', leave);
      window.removeEventListener('focus', back);
      change(true); // moving to another page of this app is leaving the exam as well
    };
  }, [report]);
}

function Answer({ question, response, onChange }) {
  const { id, kind, options } = question;
  if (options) {
    const chosen = response ?? [];
    const toggle = (option) => {
      if (kind === 'single') return onChange([option]);
      const next = chosen.includes(option) ? chosen.filter((other) => other !== option) : [...chosen, option];
      return onChange(next.length ? next : null);
    };
    return (
      <fieldset className="options">
        <legend>{kind === 'single' ? 'Choose one' : 'Choose all that apply'}</legend>
        {options.map((option, i) => (
          <label key={option.id} className="option">
            <input type={kind === 'single' ? 'radio' : 'checkbox'} name={id} checked={chosen.includes(option.id)} onChange={() => toggle(option.id)} />
            <span className={`bubble ${kind}`} aria-hidden="true">{letter(i)}</span>
            <span>{option.text}</span>
          </label>
        ))}
        {kind === 'single' && response && <button type="button" className="link" onClick={() => onChange(null)}>Clear answer</button>}
      </fieldset>
    );
  }
  const text = response ?? '';
  const change = (event) => onChange(event.target.value === '' ? null : event.target.value, 700);
  if (kind === 'written') return <label>Your answer<textarea rows={9} maxLength={10_000} value={text} onChange={change} /></label>;
  const odd = kind === 'number' && text.trim() && !/^[+\-−–]?(\d+\.?\d*|\.\d+)(e[+-]?\d{1,3})?$/i.test(text.trim());
  return (
    <div className="stack">
      <label>Your answer{kind === 'number' && ', as a number'}<input type="text" inputMode={kind === 'number' ? 'text' : undefined} autoComplete="off" spellCheck={false} maxLength={200} value={text} onChange={change} aria-describedby={odd ? 'odd' : undefined} /></label>
      {odd && <p id="odd" className="notice">Write only a number, like 12 or 0.5, without units, commas or a fraction.</p>}
    </div>
  );
}

export default function Writing({ paper, ask, onDone }) {
  const { id, questions } = paper;
  const [responses, setResponses] = useState(() => Object.fromEntries(questions.map((q) => [q.id, q.response])));
  const [flags, setFlags] = useState([]);
  const [at, setAt] = useState(0);
  const [timesAway, setTimesAway] = useState(paper.timesAway);
  const [asking, setAsking] = useState(false);
  const [ending, setEnding] = useState(false);
  const [left, setLeft] = useState(paper.msLeft);
  const [spoken, setSpoken] = useState('');
  const end = useRef(null);
  const heading = usePageFocus();

  // performance.now() ignores changes to this device's clock. The server's time left wins on every reply.
  const sync = useCallback(({ msLeft }) => { end.current = performance.now() + msLeft; }, []);
  const send = useCallback((question, response) => ask(`/student/papers/${id}/answers/${question}`, { method: 'PUT', body: { response } }), [ask, id]);
  const { add, flush, status } = useSaver({ send, onSaved: sync, onOver: onDone });

  const report = useCallback(async (away) => {
    try {
      const reply = await ask(`/student/papers/${id}/away`, { body: { away }, keepalive: true });
      sync(reply);
      setTimesAway(reply.timesAway);
      if (reply.handedIn) onDone();
    } catch { /* The connection is down. The paper itself matters more than this note. */ }
  }, [ask, id, sync, onDone]);
  useAbsence(report);

  const handIn = useCallback(async () => {
    setAsking(false);
    setEnding(true);
    try {
      if (await flush() === false && end.current > performance.now()) throw new Error('offline');
      await ask(`/student/papers/${id}/hand-in`, { method: 'POST' });
      onDone();
    } catch {
      setEnding(false);
    }
  }, [ask, flush, id, onDone]);

  const nextTry = useRef(0);
  useEffect(() => {
    end.current ??= performance.now() + paper.msLeft;
    const timer = setInterval(() => {
      const now = performance.now();
      const ms = end.current - now;
      setLeft(ms);
      const minutes = Math.ceil(ms / 60_000);
      if ([10, 5, 1].includes(minutes) && ms > minutes * 60_000 - 1500) setSpoken(`${count(minutes, 'minute')} left`);
      if (ms <= 0 && now > nextTry.current) {
        nextTry.current = now + RETRY_MS;
        handIn();
      }
    }, 500);
    return () => clearInterval(timer);
  }, [handIn, paper.msLeft]);

  const change = (question, response, delay) => {
    setResponses((old) => ({ ...old, [question]: response }));
    add(question, response, delay);
  };
  const show = (index) => {
    setAt(index);
    flush();
    heading.current.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  };
  const question = questions[at];
  const empty = questions.filter((q) => isEmpty(responses[q.id])).length;
  const flagged = flags.includes(question.id);
  const over = left <= 0;

  return (
    <main className="writing">
      <div className="exam-bar">
        <p className="exam-name">{paper.title}</p>
        <p className={status === 'offline' ? 'save-state offline' : 'save-state'} role="status">{status === 'saved' ? 'All answers saved' : status === 'saving' ? 'Saving…' : 'Not saved. Trying again, keep this page open.'}</p>
        <p className={left < 60_000 ? 'timer low' : 'timer'}><span className="hidden">Time left </span>{clock(left)}</p>
        <p className="hidden" role="status">{spoken}</p>
      </div>
      {timesAway > 0 && <p className="notice" role="status">You left this page {count(timesAway, 'time')}. Your teacher can see this.</p>}
      <div className="writing-grid">
        <section className="sheet margin stack" aria-label="Question">
          <div className="question-head">
            <h1 ref={heading} tabIndex={-1}>Question {at + 1} <small>of {questions.length}</small></h1>
            <p className="got">{marks(question.marks)}{question.penalty > 0 && <small>, −{question.penalty} if wrong</small>}</p>
          </div>
          <p className="question-text">{question.text}</p>
          <fieldset className="plain" disabled={over || ending}><Answer key={question.id} question={question} response={responses[question.id]} onChange={(response, delay) => change(question.id, response, delay)} /></fieldset>
          <div className="buttons spread">
            <button type="button" disabled={at === 0} onClick={() => show(at - 1)}>Previous</button>
            <button type="button" aria-pressed={flagged} onClick={() => setFlags(flagged ? flags.filter((f) => f !== question.id) : [...flags, question.id])}>Come back later</button>
            {at < questions.length - 1
              ? <button type="button" className="primary" onClick={() => show(at + 1)}>Next</button>
              : <button type="button" className="primary" disabled={ending} onClick={() => setAsking(true)}>Hand in</button>}
          </div>
        </section>
        <nav className="sheet overview" aria-label="All questions">
          <ol>
            {questions.map((q, i) => {
              const done = !isEmpty(responses[q.id]);
              return (
                <li key={q.id}>
                  <button type="button" className={`number${done ? ' done' : ''}${flags.includes(q.id) ? ' flagged' : ''}`} aria-current={i === at ? 'step' : undefined} onClick={() => show(i)}>
                    {i + 1}<span className="hidden">{done ? ', answered' : ', no answer'}{flags.includes(q.id) && ', come back later'}</span>
                  </button>
                </li>
              );
            })}
          </ol>
          <p className="small">{questions.length - empty} of {questions.length} answered</p>
          <button type="button" disabled={ending} onClick={() => setAsking(true)}>Hand in</button>
        </nav>
      </div>
      {asking && !over && (
        <Ask title="Hand in your paper?" yes="Hand in" no="Keep writing" onYes={handIn} onNo={() => setAsking(false)}>
          <p>{empty ? `${count(empty, 'question has', 'questions have')} no answer yet. ` : 'Every question has an answer. '}You cannot change anything after this.</p>
        </Ask>
      )}
    </main>
  );
}
