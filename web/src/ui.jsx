import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';

const decode = (part) => { try { return decodeURIComponent(part); } catch { return part; } };
const subscribe = (listener) => {
  window.addEventListener('hashchange', listener);
  return () => window.removeEventListener('hashchange', listener);
};
export const useRoute = () => useSyncExternalStore(subscribe, () => window.location.hash.replace(/^#\/?/, '')).split('/').filter(Boolean).map(decode);
export const go = (path) => { window.location.hash = `/${path}`; };

let firstPage = true;
/** Move the focus to a page's heading when the page changes, so keyboards and screen readers follow along. */
export function usePageFocus() {
  const heading = useRef(null);
  useEffect(() => {
    document.title = `${heading.current.textContent} | Parcha`;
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
export function useAction(firstError = '') {
  const [error, setError] = useState(firstError);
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
  useLayoutEffect(() => {
    const dialog = box.current;
    dialog.showModal();
    return () => dialog.close(); // gives the focus back to the button that opened it
  }, []);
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

let guard = null;
/** While `message` is set, ask before leaving. With `links`, that covers links in the app and closing the tab too. */
export function useGuard(message, { links = false, beforeSignOut } = {}) {
  useEffect(() => {
    if (!message) return undefined;
    guard = { message, beforeSignOut };
    const click = (event) => {
      if (event.target.closest?.('a[href^="#"]') && !window.confirm(message)) event.preventDefault();
    };
    const unload = (event) => event.preventDefault();
    if (links) {
      document.addEventListener('click', click, true);
      window.addEventListener('beforeunload', unload);
    }
    return () => {
      guard = null;
      document.removeEventListener('click', click, true);
      window.removeEventListener('beforeunload', unload);
    };
  }, [message, links, beforeSignOut]);
}
export async function mayLeave() {
  if (!guard) return true;
  const { message, beforeSignOut } = guard;
  if (beforeSignOut) await Promise.race([beforeSignOut(), new Promise((resolve) => { setTimeout(resolve, 5000); })]);
  return window.confirm(message);
}
