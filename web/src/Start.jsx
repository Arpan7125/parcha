import { useState } from 'react';
import { call } from './api.js';
import { Problem, Title, useAction } from './ui.jsx';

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
    <main className="start">
      <div className="sheet start-sheet">
        <p className="brand"><img src="/bubble.svg" alt="" width="34" height="34" /> Parcha</p>
        <Title>Set the paper. Share a code. It marks itself.</Title>
        <p>Timed online exams for a class. The clock runs on the server, every answer is saved as it is given, and only written answers wait for a person.</p>
        {notice && <p className="notice" role="status">{notice}</p>}
        <Problem>{error}</Problem>
        {demo ? (
          <>
            <div className="buttons">
              <button type="button" className="primary" disabled={busy} onClick={() => tryAs('student')}>Take an exam</button>
              <button type="button" disabled={busy} onClick={() => tryAs('teacher')}>Look around as a teacher</button>
            </div>
            <p role="status">{busy && 'Setting up your class. This takes a few seconds.'}</p>
            <p className="small">You get your own sample class with invented classmates. No account needed, and you can switch sides at any time.</p>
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
    </main>
  );
}
