import { useCallback, useEffect, useRef, useState } from 'react';
import { clock, count, marks } from './format.js';
import { Ask, usePageFocus, useGuard } from './ui.jsx';

const letter = (i) => String.fromCharCode(65 + i);
const isEmpty = (response) => response === null || (typeof response === 'string' && !response.trim());
const RETRY_MS = 3000;
const MAX_WAIT_MS = 4000;

/**
 * Sends answers one after the other, newest version of each, and keeps trying while the connection is down.
 * There is one per paper for as long as this tab lives, so answers still on their way survive a visit to another page.
 */
class Saver {
  waiting = new Map();
  status = 'saved';
  #running = null;
  #timer = null;
  #since = 0;
  listeners = {};

  add(id, response, delay = 0) {
    if (!this.waiting.size) this.#since = Date.now();
    this.waiting.set(id, response);
    if (this.status !== 'offline') this.#show('saving');
    clearTimeout(this.#timer);
    // Someone who types without a pause still gets saved every few seconds.
    this.#timer = setTimeout(() => this.flush(), Math.max(0, Math.min(delay, this.#since + MAX_WAIT_MS - Date.now())));
  }

  /** True when everything is saved, false when some of it could not be sent. */
  flush() {
    clearTimeout(this.#timer);
    this.#running ??= this.#run().finally(() => { this.#running = null; });
    return this.#running;
  }

  async #run() {
    while (this.waiting.size) {
      const [[id, response]] = this.waiting;
      try {
        const reply = await this.listeners.send(id, response);
        // A newer answer may have been given meanwhile. Then this one stays in the list.
        if (this.waiting.get(id) === response) this.waiting.delete(id);
        this.#since = Date.now();
        this.#show('saving');
        this.listeners.onSaved(reply);
      } catch (error) {
        if (error.status === 409) {
          const lost = [...this.waiting.keys()];
          this.waiting.clear();
          this.listeners.onOver(lost);
          return false;
        }
        if (error.status === 400 || error.status === 401) {
          this.waiting.delete(id);
        } else {
          this.#show('offline');
          this.#timer = setTimeout(() => this.flush(), RETRY_MS);
          return false;
        }
      }
    }
    this.#show('saved');
    return true;
  }

  #show(status) {
    this.status = status;
    this.listeners.onStatus(status);
  }
}
const savers = new Map();
function saverFor(paper) {
  if (!savers.has(paper)) savers.set(paper, new Saver());
  return savers.get(paper);
}

/** Tells the server when the student leaves this page and comes back, and does not give up until it knows. */
function useAbsence(report) {
  useEffect(() => {
    let away = false;
    let told = false;
    let telling = false;
    let gone = false;
    const tell = async () => {
      if (telling) return;
      telling = true;
      while (away !== told && !gone) {
        const next = away;
        try {
          await report(next);
          told = next;
        } catch {
          await new Promise((resolve) => { setTimeout(resolve, RETRY_MS); });
        }
      }
      telling = false;
    };
    const change = (next) => { away = next; tell(); };
    const leave = () => change(true);
    const back = () => { if (!document.hidden) change(false); };
    const visibility = () => (document.hidden ? leave() : back());
    document.addEventListener('visibilitychange', visibility);
    window.addEventListener('blur', leave);
    window.addEventListener('focus', back);
    return () => {
      gone = true;
      document.removeEventListener('visibilitychange', visibility);
      window.removeEventListener('blur', leave);
      window.removeEventListener('focus', back);
      report(true).catch(() => {}); // moving to another page of this app is leaving the exam as well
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
  const [saver] = useState(() => saverFor(id));
  const [responses, setResponses] = useState(() => Object.fromEntries(questions.map((q) => [q.id, saver.waiting.has(q.id) ? saver.waiting.get(q.id) : q.response])));
  const [flags, setFlags] = useState(() => JSON.parse(sessionStorage.getItem(`later-${id}`)) ?? []);
  const [at, setAt] = useState(0);
  const [timesAway, setTimesAway] = useState(paper.timesAway);
  const [status, setStatus] = useState(saver.status);
  const [asking, setAsking] = useState(false);
  const [ending, setEnding] = useState(false); // the student pressed Hand in, or the time is up
  const [stuck, setStuck] = useState(false); // handing in did not work yet
  const [left, setLeft] = useState(paper.msLeft);
  const [spoken, setSpoken] = useState('');
  const end = useRef(null);
  const heading = usePageFocus();
  const list = useRef(null);
  // A long answer sheet scrolls in its own box and keeps up with the question.
  useEffect(() => {
    const box = list.current.getBoundingClientRect();
    const row = list.current.children[at].getBoundingClientRect();
    if (row.top < box.top) list.current.scrollTop -= box.top - row.top;
    else if (row.bottom > box.bottom) list.current.scrollTop += row.bottom - box.bottom;
  }, [at]);

  // performance.now() ignores changes to this device's clock. The server's time left wins on every reply.
  const sync = useCallback(({ msLeft }) => { end.current = performance.now() + msLeft; }, []);

  useEffect(() => {
    saver.listeners = {
      send: (question, response) => ask(`/student/papers/${id}/answers/${question}`, { method: 'PUT', body: { response } }),
      onSaved: sync,
      onStatus: setStatus,
      onOver: (lost) => onDone(questions.flatMap((q, i) => (lost.includes(q.id) ? [i + 1] : []))),
    };
    const flush = () => saver.flush();
    const hidden = () => { if (document.hidden) flush(); };
    const warn = (event) => { if (saver.waiting.size) event.preventDefault(); };
    flush();
    window.addEventListener('beforeunload', warn);
    window.addEventListener('online', flush);
    document.addEventListener('visibilitychange', hidden);
    return () => {
      window.removeEventListener('beforeunload', warn);
      window.removeEventListener('online', flush);
      document.removeEventListener('visibilitychange', hidden);
      flush();
    };
  }, [saver, ask, id, sync, onDone, questions]);
  useGuard('Your exam is still running, and the clock does not stop. Sign out anyway?', { beforeSignOut: useCallback(() => saver.flush(), [saver]) });

  const report = useCallback(async (away) => {
    if (away) {
      const reply = await ask(`/student/papers/${id}/away`, { body: { away }, keepalive: true });
      sync(reply);
      return;
    }
    // Reading the paper again ends the absence, and shows answers given in another tab meanwhile.
    const now = await ask(`/student/papers/${id}`);
    if (now.handedIn) { onDone([]); return; }
    sync(now);
    setTimesAway(now.timesAway);
    setResponses((old) => Object.fromEntries(now.questions.map((q) => [q.id, saver.waiting.has(q.id) ? old[q.id] : q.response])));
  }, [ask, id, sync, onDone, saver]);
  useAbsence(report);

  // Hand in, and keep trying until the server has the paper.
  useEffect(() => {
    if (!ending) return undefined;
    let stopped = false;
    let timer;
    const attempt = async () => {
      try {
        if (!await saver.flush()) throw new Error('Not everything is saved');
        if (stopped) return;
        await ask(`/student/papers/${id}/hand-in`, { method: 'POST' });
        onDone([]);
      } catch {
        if (stopped) return;
        setStuck(true);
        timer = setTimeout(attempt, RETRY_MS);
      }
    };
    attempt();
    return () => { stopped = true; clearTimeout(timer); };
  }, [ending, saver, ask, id, onDone]);

  useEffect(() => {
    end.current ??= performance.now() + paper.msLeft;
    const timer = setInterval(() => {
      const ms = end.current - performance.now();
      setLeft(ms);
      const minutes = Math.ceil(ms / 60_000);
      if ([10, 5, 1].includes(minutes) && ms > minutes * 60_000 - 1500) setSpoken(`${count(minutes, 'minute')} left`);
      if (ms <= 0) { setAsking(false); setEnding(true); }
    }, 500);
    return () => clearInterval(timer);
  }, [paper.msLeft]);

  const change = (question, response, delay) => {
    setResponses((old) => ({ ...old, [question]: response }));
    saver.add(question, response, delay);
  };
  const show = (index) => {
    setAt(index);
    saver.flush();
    heading.current.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  };
  const flag = (question) => {
    const next = flags.includes(question) ? flags.filter((f) => f !== question) : [...flags, question];
    sessionStorage.setItem(`later-${id}`, JSON.stringify(next));
    setFlags(next);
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
      {stuck && (
        <div className="error stack" role="alert">
          <p><strong>Your paper is not handed in yet.</strong> {over ? 'The time is up, but t' : 'T'}he server cannot be reached. Keep this page open: it tries again every few seconds.</p>
          {!over && <button type="button" onClick={() => { setEnding(false); setStuck(false); }}>Keep writing</button>}
        </div>
      )}
      {timesAway > 0 && <p className="notice" role="status">You left this page {count(timesAway, 'time')}. Your teacher can see this.</p>}
      <div className="writing-grid">
        <section className="sheet margin stack" aria-label="Question">
          <div className="question-head">
            <h1 ref={heading} tabIndex={-1}>Question {at + 1} <small>of {questions.length}</small></h1>
            <p className="got">{marks(question.marks)}{question.penalty > 0 && <small>, −{question.penalty} if wrong</small>}</p>
          </div>
          <p className="question-text">{question.text}</p>
          <fieldset className="plain" disabled={ending}><Answer key={question.id} question={question} response={responses[question.id]} onChange={(response, delay) => change(question.id, response, delay)} /></fieldset>
          <div className="buttons spread">
            <button type="button" disabled={at === 0} onClick={() => show(at - 1)}>Previous</button>
            <button type="button" aria-pressed={flagged} onClick={() => flag(question.id)}>Come back later</button>
            {at < questions.length - 1
              ? <button type="button" className="primary" onClick={() => show(at + 1)}>Next</button>
              : <button type="button" className="primary" disabled={ending} onClick={() => setAsking(true)}>Hand in</button>}
          </div>
        </section>
        <nav className="sheet overview" aria-label="All questions">
          <h2>Answer sheet</h2>
          <ol ref={list}>
            {questions.map((q, i) => {
              const done = !isEmpty(responses[q.id]);
              return (
                <li key={q.id}>
                  <button type="button" className={`strip${flags.includes(q.id) ? ' flagged' : ''}`} aria-current={i === at ? 'step' : undefined} onClick={() => show(i)}>
                    <span className="strip-number">{i + 1}</span>
                    <span className="strip-answer" aria-hidden="true">
                      {q.options
                        ? q.options.map((option, j) => <span key={option.id} className={responses[q.id]?.includes(option.id) ? 'dot filled' : 'dot'}>{letter(j)}</span>)
                        : <span className={done ? 'dash filled' : 'dash'} />}
                    </span>
                    <span className="hidden">{done ? ', answered' : ', no answer'}{flags.includes(q.id) && ', come back later'}</span>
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
        <Ask title="Hand in your paper?" yes="Hand in" no="Keep writing" onYes={() => { setAsking(false); setEnding(true); }} onNo={() => setAsking(false)}>
          <p>{empty ? `${count(empty, 'question has', 'questions have')} no answer yet. ` : 'Every question has an answer. '}You cannot change anything after this.</p>
        </Ask>
      )}
    </main>
  );
}
