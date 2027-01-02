import { useState } from 'react';
import AnswerSheet from './AnswerSheet.jsx';
import { call } from './api.js';
import { Problem, Title, useAction } from './ui.jsx';

const KINDS = [
  ['One right option', 'Right or wrong, nothing between'],
  ['Several right options', 'All of them, or no marks'],
  ['Number', 'Right when it is inside the range you allow'],
  ['Short answer', 'Checked against every answer you accept'],
  ['Written answer', 'Yours to mark, with the name hidden and your guide next to it'],
];
const PROMISES = [
  ['The server keeps the time', 'Changing the clock on a laptop does nothing. When the time is up, the paper is collected, even if the browser is gone.'],
  ['One try each', 'Opening the exam in two tabs gives the same paper and the same clock.'],
  ['No cameras', 'You see when a student left the page and for how long. That is a reason to ask, not proof of cheating.'],
];

export default function Start({ demo, notice, onEnter }) {
  const [creating, setCreating] = useState(false);
  const { run, busy, error, setError } = useAction();

  const tryAs = (role) => run(async () => {
    const world = await call('/demo', { method: 'POST' });
    onEnter({ ...world, token: world[role] });
  });

  function submit(event) {
    event.preventDefault();
    const body = Object.fromEntries(new FormData(event.currentTarget));
    run(async () => onEnter({ token: (await call(creating ? '/register' : '/sign-in', { body })).token }));
  }

  return (
    <div className="start">
      <header className="start-top">
        <p className="brand"><img src="/bubble.svg" alt="" width="32" height="32" /> Parcha</p>
        <a href="https://github.com/Arpan7125/parcha">Code on GitHub</a>
      </header>
      <main>
        <section className="hero">
          <div className="hero-words">
            <Title><span>Set the paper. </span><span>Share a code. </span><span>It marks itself.</span></Title>
            <p className="lead">Timed online exams for a class. Every answer is saved as it is given, and only written answers wait for a person.</p>
            {notice && <p className="notice" role="status">{notice}</p>}
            <Problem>{error}</Problem>
            {demo ? (
              <>
                <div className="buttons">
                  <button type="button" className="primary big" disabled={busy} onClick={() => tryAs('student')}>Take an exam</button>
                  <button type="button" className="big" disabled={busy} onClick={() => tryAs('teacher')}>Look around as a teacher</button>
                </div>
                <p className="hero-small" role="status">{busy ? 'Setting up your class. This takes a few seconds.' : 'You get a sample class with invented classmates. No account needed.'}</p>
              </>
            ) : (
              <form className="stack" onSubmit={submit}>
                  {creating && (
                    <>
                      <fieldset className="row">
                        <legend>I am a</legend>
                        <label className="tick"><input type="radio" name="role" value="student" defaultChecked /> Student</label>
                        <label className="tick"><input type="radio" name="role" value="teacher" /> Teacher</label>
                      </fieldset>
                      <label>Name<input name="name" autoComplete="name" required minLength={2} maxLength={60} /></label>
                    </>
                  )}
                  <label>Email<input name="email" type="email" autoComplete="email" required /></label>
                  <label>Password{creating && ', at least 10 characters'}<input name="password" type="password" autoComplete={creating ? 'new-password' : 'current-password'} required minLength={creating ? 10 : 1} /></label>
                  <button className="primary" disabled={busy}>{creating ? 'Create account' : 'Sign in'}</button>
                  <button type="button" className="link" onClick={() => { setCreating(!creating); setError(''); }}>{creating ? 'I already have an account' : 'Create an account'}</button>
                </form>
            )}
          </div>
          <AnswerSheet />
        </section>
        <section className="start-part" aria-labelledby="kinds">
          <div>
            <h2 id="kinds">Four kinds mark themselves. The fifth is yours.</h2>
            <p>Mix them in one exam. You can take marks off for wrong answers in the first four. An empty answer never costs marks.</p>
          </div>
          <dl className="kinds">
            {KINDS.map(([kind, how], i) => (
              <div key={kind}><dt><span className={i < 4 ? 'bubble filled' : 'bubble'} aria-hidden="true">{i + 1}</span>{kind}</dt><dd>{how}</dd></div>
            ))}
          </dl>
        </section>
        <section className="start-part" aria-labelledby="promises">
          <h2 id="promises">Fair to the whole class</h2>
          <dl className="promises">{PROMISES.map(([name, text]) => <div key={name}><dt>{name}</dt><dd>{text}</dd></div>)}</dl>
        </section>
      </main>
      <footer className="start-end">
        <p><span lang="hi">परचा</span> is Hindi for an exam paper.</p>
        <p>Built by Arpan Mukherjee with AI help, started in December 2026.</p>
      </footer>
    </div>
  );
}
