import { useState } from 'react';
import { marks as marksText } from './format.js';

const letter = (i) => String.fromCharCode(65 + i);

function Options({ question }) {
  const chosen = question.response ?? [];
  return (
    <ul className="marked-options">
      {question.options.map((option, i) => {
        const right = question.key.correct.includes(option.id);
        const picked = chosen.includes(option.id);
        const note = [picked && 'chosen', right && 'right answer'].filter(Boolean).join(', ');
        return (
          <li key={option.id} className={right ? 'right' : picked ? 'wrong' : ''}>
            <span className={`bubble ${question.kind}${picked ? ' filled' : ''}`} aria-hidden="true">{letter(i)}</span>
            <span>{option.text}{note && <small> ({note})</small>}</span>
          </li>
        );
      })}
    </ul>
  );
}

function keyText({ kind, key }) {
  if (kind === 'number') return `${key.value}${key.tolerance ? `, up to ${key.tolerance} off is fine` : ''}`;
  if (kind === 'short') return key.accepted.join(', or ');
  return key.guide;
}

export function SetMarks({ value, min, max, onSave, busy, label }) {
  const [text, setText] = useState(value === null ? '' : String(value));
  return (
    <form className="set-marks" onSubmit={(event) => { event.preventDefault(); onSave(Number(text)); }}>
      <label><span className="hidden">{label}</span><input type="number" required step="0.25" min={min} max={max} value={text} onChange={(event) => setText(event.target.value)} /></label>
      <span>of {max}</span>
      <button disabled={busy}>Save marks</button>
    </form>
  );
}

/** A handed-in paper with the answers, the key and the marks. Teachers can also change the marks. */
export default function Marked({ questions, onMarks, busy }) {
  return (
    <ol className="marked">
      {questions.map((question, i) => (
        <li key={question.id}>
          <div className="question-head">
            <h2>{i + 1}. <span className="question-text">{question.text}</span></h2>
            <p className="got">{question.marks === null ? 'Not marked yet' : `${Math.round(question.marks * 100) / 100} of ${marksText(question.outOf)}`}{question.byHand && <small> by hand</small>}</p>
          </div>
          {question.options
            ? <>{question.response === null && <p className="small">No answer.</p>}<Options question={question} /></>
            : (
              <dl className="answer">
                <dt>Answer</dt><dd className="given">{question.response ?? 'No answer.'}</dd>
                {keyText(question) && <><dt>{question.kind === 'written' ? 'Marking guide' : 'Right answer'}</dt><dd className="given">{keyText(question)}</dd></>}
              </dl>
            )}
          {onMarks && question.response !== null && (
            <SetMarks key={question.marks} value={question.marks} min={-question.penalty} max={question.outOf} busy={busy} label={`Marks for question ${i + 1}`} onSave={(value) => onMarks(question.id, value)} />
          )}
        </li>
      ))}
    </ol>
  );
}
