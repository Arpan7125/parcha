import { randomUUID } from 'node:crypto';
import { AppError } from './errors.js';
import { forStudent, keyOf, layoutOf, mark, readResponse } from './questions.js';

/** The last answer may still be on its way when the time runs out. */
export const GRACE_MS = 5000;
const MAX_ABSENCES = 200;

/**
 * Hand in a paper and mark it, once. The row lock means a last save is either in before the marking or refused.
 * With `force` the paper is taken now. Without it, only when its time and the grace period are over.
 */
export function finishAttempt(db, attemptId, { now, force = false }) {
  return db.tx(async (query) => {
    const [attempt] = await query('select exam_id, due_at, submitted_at from attempts where id = $1 for update', [attemptId]);
    if (!attempt || attempt.submitted_at) return;
    const late = now >= attempt.due_at;
    if (!force && now.getTime() < attempt.due_at.getTime() + GRACE_MS) return;
    const questions = await query('select id, kind, body, marks, penalty from exam_questions where exam_id = $1', [attempt.exam_id]);
    const saved = new Map((await query('select question_id, response from answers where attempt_id = $1', [attemptId])).map((row) => [row.question_id, row.response]));
    const rows = questions.map((question) => {
      const response = saved.get(question.id) ?? null;
      return { attempt_id: attemptId, question_id: question.id, response, marks: mark(question, response), by_hand: false };
    });
    await query(
      `insert into answers select * from jsonb_populate_recordset(null::answers, $1::jsonb)
       on conflict (attempt_id, question_id) do update set marks = excluded.marks`,
      [JSON.stringify(rows)],
    );
    const end = late ? attempt.due_at : now;
    await query('update attempts set submitted_at = $2, ended_by = $3 where id = $1', [attemptId, end, late ? 'time' : 'student']);
    await query('update absences set back_at = greatest(left_at, $2) where attempt_id = $1 and back_at is null', [attemptId, end]);
  });
}

/** Collect papers whose time is over, also when the student's browser is gone. One exam's, one student's, or all. */
export async function finishOverdue(db, now, { examId = null, studentId = null } = {}) {
  const overdue = await db.query(
    `select id from attempts where submitted_at is null and due_at <= $1
       and ($2::uuid is null or exam_id = $2) and ($3::uuid is null or student_id = $3) order by due_at limit 200`,
    [new Date(now.getTime() - GRACE_MS), examId, studentId],
  );
  for (const { id } of overdue) await finishAttempt(db, id, { now });
}

/** Every question of a handed-in paper with the answer, the key and the marks, in the exam's own order. */
export async function markedQuestions(db, attemptId) {
  const rows = await db.query(
    `select q.id, q.kind, q.body, q.marks as "outOf", q.penalty, n.response, n.marks, n.by_hand as "byHand"
     from answers n join exam_questions q on q.id = n.question_id where n.attempt_id = $1 order by q.position`,
    [attemptId],
  );
  return rows.map(({ body, ...row }) => ({ ...row, text: body.text, ...(body.options && { options: body.options }), key: keyOf({ kind: row.kind, body }) }));
}

/** Everything a student can do. */
export class Papers {
  constructor({ db, now = () => new Date(), random = Math.random }) {
    Object.assign(this, { db, now, random });
  }

  async mine(student) {
    await finishOverdue(this.db, this.now(), { studentId: student.id });
    return this.db.query(
      `select a.id, e.title, e.code, a.started_at as "startedAt", a.submitted_at as "submittedAt", e.released_at as "releasedAt",
         case when e.released_at is not null then (select sum(marks) from answers where attempt_id = a.id) end as score,
         (select sum(marks) from exam_questions where exam_id = e.id) as "outOf"
       from attempts a join exams e on e.id = a.exam_id where a.student_id = $1 order by a.started_at desc`,
      [student.id],
    );
  }

  async lookUp(student, code) {
    const [exam] = await this.db.query(
      `select e.title, e.instructions, e.minutes, e.opens_at as "opensAt", e.closes_at as "closesAt", e.code, t.name as teacher,
         (select count(*)::int from exam_questions where exam_id = e.id) as questions,
         (select sum(marks) from exam_questions where exam_id = e.id) as "outOf",
         (select coalesce(max(penalty), 0) from exam_questions where exam_id = e.id) as "maxPenalty",
         (select id from attempts where exam_id = e.id and student_id = $2) as "attemptId"
       from exams e join accounts t on t.id = e.teacher_id
       where e.code = $1 and t.demo_id is not distinct from $3`,
      [code, student.id, student.demoId ?? null],
    );
    if (!exam) throw new AppError(404, 'No exam has this code. Check it with your teacher.');
    return { ...exam, now: this.now() };
  }

  /** Starting twice, from two tabs or after a crash, gives the same paper and the same clock. */
  start(student, code) {
    return this.db.tx(async (query) => {
      const now = this.now();
      const [exam] = await query(
        `select e.id, e.minutes, e.opens_at, e.closes_at from exams e join accounts t on t.id = e.teacher_id
         where e.code = $1 and t.demo_id is not distinct from $2 for share of e`,
        [code, student.demoId ?? null],
      );
      if (!exam) throw new AppError(404, 'No exam has this code. Check it with your teacher.');
      const existing = async () => (await query('select id from attempts where exam_id = $1 and student_id = $2', [exam.id, student.id]))[0];
      const before = await existing();
      if (before) return before;
      if (now < exam.opens_at) throw new AppError(409, 'This exam has not opened yet.');
      if (now >= exam.closes_at) throw new AppError(409, 'This exam has closed.');
      const questions = await query('select id, body from exam_questions where exam_id = $1 order by position', [exam.id]);
      const due = new Date(Math.min(now.getTime() + exam.minutes * 60_000, exam.closes_at.getTime()));
      await query(
        'insert into attempts (id, exam_id, student_id, layout, started_at, due_at) values ($1, $2, $3, $4::jsonb, $5, $6) on conflict (exam_id, student_id) do nothing',
        [randomUUID(), exam.id, student.id, JSON.stringify(layoutOf(questions, this.random)), now, due],
      );
      return existing();
    });
  }

  async #attempt(query, student, id, lock = '') {
    const [attempt] = await query(`select id, exam_id, layout, due_at, submitted_at from attempts where id = $1 and student_id = $2 ${lock}`, [id, student.id]);
    if (!attempt) throw new AppError(404, 'This paper does not exist.');
    return attempt;
  }

  async paper(student, id) {
    await finishAttempt(this.db, id, { now: this.now() });
    const attempt = await this.#attempt(this.db.query, student, id);
    const [exam] = await this.db.query('select title, instructions from exams where id = $1', [attempt.exam_id]);
    if (attempt.submitted_at) return { id, title: exam.title, handedIn: true };
    const questions = await this.db.query('select id, kind, body, marks, penalty from exam_questions where exam_id = $1', [attempt.exam_id]);
    const saved = await this.db.query('select question_id, response from answers where attempt_id = $1', [id]);
    return {
      id, ...exam, ...await this.away(student, id, false),
      questions: attempt.layout.map((place) => ({
        ...forStudent(questions.find((q) => q.id === place.id), place.options),
        response: saved.find((row) => row.question_id === place.id)?.response ?? null,
      })),
    };
  }

  save(student, id, questionId, input) {
    return this.db.tx(async (query) => {
      const attempt = await this.#attempt(query, student, id, 'for update');
      const now = this.now();
      if (attempt.submitted_at || now.getTime() >= attempt.due_at.getTime() + GRACE_MS) throw new AppError(409, 'Time is up. This paper has been handed in.');
      const [question] = await query('select kind, body from exam_questions where id = $1 and exam_id = $2', [questionId, attempt.exam_id]);
      if (!question) throw new AppError(404, 'This question is not in your paper.');
      const response = readResponse(question, input);
      if (response === undefined) throw new AppError(400, 'This answer does not fit the question.');
      await query(
        `insert into answers (attempt_id, question_id, response) values ($1, $2, $3::jsonb)
         on conflict (attempt_id, question_id) do update set response = excluded.response`,
        [id, questionId, response === null ? null : JSON.stringify(response)],
      );
      return { msLeft: attempt.due_at - now };
    });
  }

  /** The student left the exam page or came back. The server's clock decides how long it was. */
  away(student, id, isAway) {
    return this.db.tx(async (query) => {
      const attempt = await this.#attempt(query, student, id, 'for update');
      const now = this.now();
      if (!attempt.submitted_at && now < attempt.due_at) {
        if (isAway) {
          await query(
            `insert into absences (attempt_id, left_at) select $1, $2
             where not exists (select 1 from absences where attempt_id = $1 and back_at is null)
               and (select count(*) from absences where attempt_id = $1) < ${MAX_ABSENCES}`,
            [id, now],
          );
        } else {
          await query('update absences set back_at = $2 where attempt_id = $1 and back_at is null', [id, now]);
        }
      }
      const [{ count }] = await query('select count(*)::int as count from absences where attempt_id = $1', [id]);
      return { handedIn: Boolean(attempt.submitted_at), msLeft: attempt.due_at - now, timesAway: count };
    });
  }

  async handIn(student, id) {
    await this.#attempt(this.db.query, student, id);
    await finishAttempt(this.db, id, { now: this.now(), force: true });
  }

  async result(student, id) {
    const [row] = await this.db.query(
      `select a.id, e.title, a.submitted_at as "submittedAt", a.ended_by as "endedBy", e.released_at as "releasedAt"
       from attempts a join exams e on e.id = a.exam_id where a.id = $1 and a.student_id = $2`,
      [id, student.id],
    );
    if (!row?.submittedAt) throw new AppError(404, 'There is no result for this paper yet.');
    return { ...row, questions: row.releasedAt ? await markedQuestions(this.db, id) : null };
  }
}
