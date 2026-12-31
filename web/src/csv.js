import { toField } from './format.js';

const local = (value) => (value ? toField(value).replace('T', ' ') : '');

/** A cell that starts like a formula would run in Excel, so a student could plant one in their name. */
function cell(value) {
  let text = String(value ?? '');
  if (typeof value === 'string' && /^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\n\r]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

export const toCsv = (rows) => `\uFEFF${rows.map((row) => row.map(cell).join(',')).join('\r\n')}\r\n`;

export function resultsCsv({ exam, attempts }) {
  const outOf = exam.questions.reduce((sum, q) => sum + q.marks, 0);
  return toCsv([
    ['Name', 'Email', 'Score', 'Out of', 'Answers to mark', 'Started', 'Handed in', 'Ended by', 'Times away', 'Seconds away'],
    ...attempts.map((a) => [a.name, a.email, a.submittedAt ? a.score : '', outOf, a.toMark, local(a.startedAt), local(a.submittedAt), a.endedBy, a.timesAway, a.secondsAway]),
  ]);
}
