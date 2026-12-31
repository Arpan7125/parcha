import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';

const subscribe = (listener) => {
  window.addEventListener('hashchange', listener);
  return () => window.removeEventListener('hashchange', listener);
};
export const useRoute = () => useSyncExternalStore(subscribe, () => window.location.hash.replace(/^#\/?/, '')).split('/').filter(Boolean);
export const go = (path) => { window.location.hash = `/${path}`; };

let firstPage = true;
/** Move the focus to a page's heading when the page changes, so keyboards and screen readers follow along. */
export function usePageFocus() {
  const heading = useRef(null);
  useEffect(() => {
    if (!firstPage) {
      heading.current.focus({ preventScroll: true });
      window.scrollTo(0, 0);
    }
    firstPage = false;
  }, []);
  return heading;
}
export const Title = ({ children }) => <h1 ref={usePageFocus()} tabIndex={-1}>{children}</h1>;

/** Load data for a page, and again every `everyMs` when given. */
export function useLoad(load, everyMs = 0) {
  const [state, setState] = useState({ data: null, error: '' });
  const newest = useRef(0);
  const reload = useCallback(async () => {
    const mine = ++newest.current;
    try {
      const data = await load();
      if (mine === newest.current) setState({ data, error: '' });
    } catch (error) {
      if (mine === newest.current) setState((old) => ({ ...old, error: error.message }));
    }
  }, [load]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the state is set after the request, not during the effect
    reload();
    if (!everyMs) return undefined;
    const timer = setInterval(() => { if (!document.hidden) reload(); }, everyMs);
    return () => clearInterval(timer);
  }, [reload, everyMs]);
  return { ...state, reload };
}

/** Run one action at a time and keep its error for the page to show. */
export function useAction() {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const run = useCallback(async (action) => {
    if (running.current) return false;
    running.current = true;
    setBusy(true);
    setError('');
    try {
      await action();
      return true;
    } catch (problem) {
      setError(problem.message);
      return false;
    } finally {
      running.current = false;
      setBusy(false);
    }
  }, []);
  return { run, busy, error, setError };
}

export const Problem = ({ children }) => (children ? <p className="error" role="alert">{children}</p> : null);

export function Loading({ error, reload }) {
  if (error) return <div className="stack"><Problem>{error}</Problem><button type="button" onClick={reload}>Try again</button></div>;
  return <p role="status">Loading…</p>;
}

/** A question to the person before something that cannot be undone. Not confirm(), which counts as leaving the exam page. */
export function Ask({ title, children, yes, no = 'Go back', onYes, onNo, danger = false }) {
  const box = useRef(null);
  useEffect(() => { box.current.showModal(); }, []);
  return (
    <dialog ref={box} aria-labelledby="ask-title" onCancel={(event) => { event.preventDefault(); onNo(); }}>
      <h2 id="ask-title">{title}</h2>
      {children}
      <div className="buttons">
        <button type="button" onClick={onNo}>{no}</button>
        <button type="button" className={danger ? 'danger' : 'primary'} onClick={onYes}>{yes}</button>
      </div>
    </dialog>
  );
}
