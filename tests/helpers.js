import { randomUUID } from 'node:crypto';
import { after, describe } from 'node:test';
import { Papers } from '../server/core/papers.js';
import { Teaching } from '../server/core/teaching.js';
import { openInMemory, openPostgres } from '../server/db.js';

export const MINUTE = 60_000;
export const QUESTIONS = {
  single: { kind: 'single', topic: 'T', text: 'Pick one', options: [{ text: 'yes', correct: true }, { text: 'no', correct: false }, { text: 'maybe', correct: false }] },
  multi: { kind: 'multi', topic: 'T', text: 'Pick two', options: [{ text: 'a', correct: true }, { text: 'b', correct: true }, { text: 'c', correct: false }] },
  number: { kind: 'number', topic: 'T', text: 'Pi', value: 3.14, tolerance: 0.01 },
  short: { kind: 'short', topic: 'T', text: 'Name it', accepted: ['DNS', 'Domain Name System'] },
  written: { kind: 'written', topic: 'T', text: 'Explain', guide: 'secret guide' },
};

/** Runs the same tests on the in-memory database and, when TEST_DATABASE_URL is set, on a PostgreSQL server. */
export function onEachDatabase(name, tests) {
  const databases = [['in memory', openInMemory]];
  if (process.env.TEST_DATABASE_URL) databases.push(['PostgreSQL server', () => openPostgres(process.env.TEST_DATABASE_URL)]);
  for (const [label, open] of databases) {
    describe(`${name} (${label})`, async () => {
      const db = await open();
      after(() => db.close());
      tests(() => setup(db), db);
    });
  }
}

export async function setup(db) {
  const clock = { ms: Date.parse('2027-01-10T09:00:00Z') };
  const now = () => new Date(clock.ms);
  const teaching = new Teaching({ db, now });
  const papers = new Papers({ db, now });
  const person = async (role, name = role) => {
    const id = randomUUID();
    await db.query('insert into accounts (id, role, name) values ($1, $2, $3)', [id, role, name]);
    return { id, role, name };
  };
  const teacher = await person('teacher');

  const examInput = (picks, more = {}) => ({
    title: 'Test', instructions: '', minutes: 30, opensAt: now(), closesAt: new Date(clock.ms + 120 * MINUTE), picks, ...more,
  });
  async function exam(kinds, { marks = 2, penalty = 0.5, ...more } = {}) {
    const picks = [];
    for (const kind of kinds) picks.push({ questionId: (await teaching.addQuestion(teacher, QUESTIONS[kind])).id, marks, penalty });
    const { id } = await teaching.addExam(teacher, examInput(picks, more));
    await teaching.publish(teacher, id);
    return teaching.exam(teacher, id);
  }
  /** Start the exam and return helpers that answer by question kind. */
  async function sit(theExam, student) {
    const { id } = await papers.start(student, theExam.code);
    const paper = await papers.paper(student, id);
    const find = (kind) => paper.questions.find((q) => q.kind === kind);
    const answer = (kind, value) => {
      const question = find(kind);
      const response = question.options ? value.map((text) => question.options.find((o) => o.text === text).id) : value;
      return papers.save(student, id, question.id, response);
    };
    const marksOf = async () => Object.fromEntries((await db.query('select q.kind, n.marks from answers n join exam_questions q on q.id = n.question_id where attempt_id = $1', [id])).map((r) => [r.kind, r.marks]));
    const row = async () => (await db.query('select * from attempts where id = $1', [id]))[0];
    return { id, paper, find, answer, marksOf, row };
  }
  return { db, clock, now, teaching, papers, teacher, person, exam, examInput, sit, pass: (ms) => { clock.ms += ms; } };
}

export const refused = (status, message) => (error) => error.status === status && (!message || message.test(error.message));
