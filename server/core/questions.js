import { randomBytes } from 'node:crypto';

/** Turn what a teacher typed into the stored form. Option ids are random, so they say nothing about the answer. */
export function toBody({ kind, text, options, value, tolerance, accepted, guide }) {
  if (kind === 'number') return { text, value, tolerance };
  if (kind === 'short') return { text, accepted };
  if (kind === 'written') return { text, guide };
  const stored = options.map((option) => ({ id: randomBytes(6).toString('hex'), ...option }));
  return {
    text,
    options: stored.map(({ id, text: label }) => ({ id, text: label })),
    correct: stored.filter((option) => option.correct).map((option) => option.id),
  };
}

/** PostgreSQL refuses zero bytes and broken emoji halves, so drop them on the way in. */
export const storable = (text) => text.toWellFormed().replaceAll('\0', '');

export const tidy = (text) => text.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim().replace(/\.$/, '');

export function toNumber(text) {
  const plain = text.trim().replace(/^[−–]/, '-');
  return /^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d{1,3})?$/i.test(plain) ? Number(plain) : NaN;
}

/** The answer in the form we store, null when it is empty, or undefined when it does not fit the question. */
export function readResponse({ kind, body }, response) {
  if (response === null) return null;
  if (kind === 'single' || kind === 'multi') {
    if (!Array.isArray(response)) return undefined;
    const chosen = body.options.map((option) => option.id).filter((id) => response.includes(id));
    if (chosen.length !== response.length || (kind === 'single' && chosen.length > 1)) return undefined;
    return chosen.length ? chosen : null;
  }
  if (typeof response !== 'string' || response.length > (kind === 'written' ? 10_000 : 200)) return undefined;
  return storable(response).trim() ? storable(response) : null;
}

function isRight({ kind, body }, response) {
  if (kind === 'number') {
    const answer = toNumber(response);
    // Room for the rounding of decimals like 0.1 + 0.2, and nothing more.
    const rounding = 4 * Number.EPSILON * Math.max(Math.abs(answer), Math.abs(body.value));
    return Math.abs(answer - body.value) <= body.tolerance + rounding;
  }
  if (kind === 'short') return body.accepted.some((answer) => tidy(answer) === tidy(response));
  return response.length === body.correct.length && response.every((id) => body.correct.includes(id));
}

/** Marks for one stored answer. No answer is 0 and never costs marks. Null means a person has to mark it. */
export function mark(question, response) {
  if (response === null || response === undefined) return 0;
  if (question.kind === 'written') return null;
  return isRight(question, response) ? question.marks : 0 - question.penalty || 0;
}

/** The answer key, only for teachers and for students once results are out. */
export function keyOf({ kind, body }) {
  if (kind === 'number') return { value: body.value, tolerance: body.tolerance };
  if (kind === 'short') return { accepted: body.accepted };
  if (kind === 'written') return { guide: body.guide };
  return { correct: body.correct };
}

export function shuffle(items, random = Math.random) {
  const list = [...items];
  for (let i = list.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}

export const layoutOf = (questions, random) => shuffle(questions, random)
  .map(({ id, body }) => ({ id, ...(body.options && { options: shuffle(body.options.map((option) => option.id), random) }) }));

/** What a student sees while writing. Built field by field, so the key cannot slip through. */
export function forStudent(question, options) {
  const { id, kind, body, marks, penalty } = question;
  return {
    id, kind, marks, penalty, text: body.text,
    ...(options && { options: options.map((option) => ({ id: option, text: body.options.find((o) => o.id === option).text })) }),
  };
}
