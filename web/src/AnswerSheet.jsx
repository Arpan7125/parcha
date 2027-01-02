import { useEffect, useRef, useState } from 'react';

const NOTES = { writing: 'Pick the answers yourself, or watch the pen', marking: 'The answer key marks the sheet', marked: 'Pick an answer to start a new sheet' };
const possible = () => Boolean(window.WebGL2RenderingContext) && !navigator.connection?.saveData;

/** The 3D answer sheet on the start page. Decoration only: the page is complete without it. */
export default function AnswerSheet() {
  const holder = useRef(null);
  const sheet = useRef(null);
  const [state, setState] = useState(() => (possible() ? 'waiting' : 'none'));
  const [stage, setStage] = useState('writing');
  const [paused, setPaused] = useState(false);
  const [lost, setLost] = useState(false);
  const [gone, setGone] = useState(false);

  useEffect(() => {
    if (!possible()) return undefined;
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let left = false;
    const fail = (problem) => { console.warn('The 3D answer sheet could not start.', problem); if (!left) setState('none'); };
    // Three.js weighs more than the rest of the page, so the words and buttons come first.
    import('./sheet.js').then(async ({ createSheet }) => {
      if (left) return;
      const made = await createSheet(holder.current, { still, onStage: (now) => { if (!left) setStage(now); }, onLost: (now) => { setLost(now); if (!now) setGone(false); } });
      if (left) { made.dispose(); return; }
      sheet.current = made;
      setState(still ? 'still' : 'moving');
    }).catch(fail);
    return () => {
      left = true;
      sheet.current?.dispose();
      sheet.current = null;
    };
  }, []);

  // A graphics card that does not come back leaves no gap on the page.
  useEffect(() => {
    if (!lost) return undefined;
    const wait = setTimeout(setGone, 5000, true);
    return () => clearTimeout(wait);
  }, [lost]);

  const moving = state === 'moving' && !lost;
  return (
    <div className="desk" data-ready={moving || (state === 'still' && !lost) || undefined} data-none={state === 'none' || gone || undefined}>
      <div className="desk-view" ref={holder} aria-hidden="true" />
      {moving && (
        <div className="desk-note">
          <p aria-hidden="true">{paused ? 'The pen is resting' : NOTES[stage]}</p>
          <button type="button" className="quiet" onClick={() => { sheet.current?.setPaused(!paused); setPaused(!paused); }}>{paused ? 'Play' : 'Pause'}<span className="hidden"> the animation</span></button>
        </div>
      )}
    </div>
  );
}
