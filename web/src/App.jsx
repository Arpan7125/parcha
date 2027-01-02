import { useCallback, useEffect, useState } from 'react';
import { ApiError, call, saveSession, savedSession } from './api.js';
import Start from './Start.jsx';
import Student from './Student.jsx';
import Teacher from './Teacher.jsx';
import { Loading, mayLeave } from './ui.jsx';

export default function App() {
  const [demo, setDemo] = useState(null);
  const [me, setMe] = useState(null);
  const [error, setError] = useState('');
  const [session, setSession] = useState(savedSession);
  const [notice, setNotice] = useState('');
  const token = session?.token;

  const enter = useCallback((next, message = '') => {
    saveSession(next);
    setMe(null);
    setNotice(message);
    setSession(next);
    if (!next) window.location.hash = '';
  }, []);

  /** Every signed-in request goes through here, so an ended session always leads back to the start. */
  const ask = useCallback(async (path, options) => {
    try {
      return await call(path, { token, ...options });
    } catch (problem) {
      if (problem instanceof ApiError && problem.status === 401) enter(null, problem.message);
      throw problem;
    }
  }, [token, enter]);

  const load = useCallback(async () => {
    setError('');
    try {
      setDemo((await call('/config')).demo);
      if (token) setMe(await ask('/me'));
    } catch (problem) {
      if (problem.status !== 401) setError(problem.message);
    }
  }, [token, ask]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads from the server when the session changes
  useEffect(() => { load(); }, [load]);

  if (error || demo === null || (token && !me)) return <main className="loading"><Loading error={error} reload={load} /></main>;
  if (!token) return <Start demo={demo} notice={notice} onEnter={enter} />;

  const isTeacher = me.role === 'teacher';
  const other = demo && session[isTeacher ? 'student' : 'teacher'];
  const switchSide = async () => {
    if (isTeacher && !await mayLeave()) return;
    window.location.hash = '';
    enter({ ...session, token: other });
  };
  const signOut = async () => {
    if (!await mayLeave()) return;
    await call('/sign-out', { token, method: 'POST' }).catch(() => {});
    enter(null);
  };
  const Side = isTeacher ? Teacher : Student;
  return (
    <>
      <header className="top">
        <a className="brand" href="#/"><img src="/bubble.svg" alt="" width="30" height="30" /> Parcha</a>
        <div className="top-actions">
          <span className="who">{me.name}{me.name !== 'You' && `, ${me.role}`}</span>
          {other && <button type="button" onClick={switchSide}>Switch to {isTeacher ? 'student' : 'teacher'}</button>}
          <button type="button" onClick={signOut}>{demo ? 'End demo' : 'Sign out'}</button>
        </div>
      </header>
      {demo && <p className="demo-line">Demo class with invented classmates. Only you see it, and it is deleted after an hour without use, or sooner when the demo is full.</p>}
      <Side key={token} ask={ask} demoCode={demo ? session.code : null} />
    </>
  );
}
