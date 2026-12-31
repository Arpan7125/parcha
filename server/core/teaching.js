import { randomInt, randomUUID } from 'node:crypto';
import { AppError } from './errors.js';
import { finishAttempt, finishOverdue, markedQuestions } from './papers.js';
import { toBody } from './questions.js';

export const LIMITS = { questions: 300, exams: 100 };
export const DEMO_LIMITS = { questions: 40, exams: 10 }; // a demo class lives in memory
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0, O, 1 or I
const newCode = () => Array.from({ length: 8 }, () => LETTERS[randomInt(LETTERS.length)]).join('');

const EXAM = `id, title, instructions, minutes, opens_at as "opensAt", closes_at as "closesAt", picks, code,
  published_at as "publishedAt", released_at as "releasedAt"`;

/** Everything a teacher can do. Every query names the teacher, so nobody reaches another teacher's data. */
export class Teaching {
  constructor({ db, now = () => new Date(), limits = LIMITS }) {
    Object.assign(this, { db, now, limits });
  }

  // Question bank

  questions(teacher) {
    return this.db.query('select id, topic, kind, body from questions where teacher_id = $1 order by created_at desc, id', [teacher.id]);
  }

  async addQuestion(teacher, input) {
    const [{ count }] = await this.db.query('select count(*)::int as count from questions where teacher_id = $1', [teacher.id]);
    if (count >= this.limits.questions) throw new AppError(409, `The bank holds ${this.limits.questions} questions. Delete some first.`);
    const id = randomUUID();
    await this.db.query('insert into questions values ($1, $2, $3, $4, $5::jsonb, $6)', [id, teacher.id, input.topic, input.kind, JSON.stringify(toBody(input)), this.now()]);
    return { id };
  }

  async editQuestion(teacher, id, input) {
    const rows = await this.db.query(
      'update questions set topic = $3, kind = $4, body = $5::jsonb where id = $1 and teacher_id = $2 returning id',
      [id, teacher.id, input.topic, input.kind, JSON.stringify(toBody(input))],
    );
    if (!rows.length) throw new AppError(404, 'This question is gone.');
  }

  async deleteQuestion(teacher, id) {
    await this.db.query('delete from questions where id = $1 and teacher_id = $2', [id, teacher.id]);
  }

  // Exams

  async #exam(query, teacher, id, lock = '') {
    const [exam] = await query(`select ${EXAM} from exams where id = $1 and teacher_id = $2 ${lock}`, [id, teacher.id]);
    if (!exam) throw new AppError(404, 'This exam does not exist.');
    return exam;
  }

  exams(teacher) {
    return this.db.query(
      `select ${EXAM},
         (select count(*)::int from attempts a where a.exam_id = exams.id) as started,
         (select count(*)::int from attempts a where a.exam_id = exams.id and a.submitted_at is not null) as "handedIn",
         (select count(*)::int from answers n join attempts a on a.id = n.attempt_id where a.exam_id = exams.id and a.submitted_at is not null and n.marks is null) as "toMark"
       from exams where teacher_id = $1 order by created_at desc, id`,
      [teacher.id],
    );
  }

  async exam(teacher, id) {
    const exam = await this.#exam(this.db.query, teacher, id);
    const questions = exam.publishedAt
      ? await this.db.query('select id, topic, kind, body, marks, penalty from exam_questions where exam_id = $1 order by position', [id])
      : [];
    return { ...exam, questions };
  }

  async addExam(teacher, input) {
    const [{ count }] = await this.db.query('select count(*)::int as count from exams where teacher_id = $1', [teacher.id]);
    if (count >= this.limits.exams) throw new AppError(409, `You have ${this.limits.exams} exams. Delete some drafts first.`);
    const id = randomUUID();
    await this.db.query(
      'insert into exams (id, teacher_id, title, instructions, minutes, opens_at, closes_at, picks, created_at) values ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9)',
      [id, teacher.id, input.title, input.instructions, input.minutes, input.opensAt, input.closesAt, JSON.stringify(input.picks), this.now()],
    );
    return { id };
  }

  async editExam(teacher, id, input) {
    const rows = await this.db.query(
      `update exams set title = $3, instructions = $4, minutes = $5, opens_at = $6, closes_at = $7, picks = $8::jsonb
       where id = $1 and teacher_id = $2 and published_at is null returning id`,
      [id, teacher.id, input.title, input.instructions, input.minutes, input.opensAt, input.closesAt, JSON.stringify(input.picks)],
    );
    if (rows.length) return;
    await this.#exam(this.db.query, teacher, id);
    throw new AppError(409, 'This exam is published, so it cannot change. Take it back to a draft first.');
  }

  async deleteExam(teacher, id) {
    const rows = await this.db.query('delete from exams where id = $1 and teacher_id = $2 and published_at is null returning id', [id, teacher.id]);
    if (rows.length) return;
    await this.#exam(this.db.query, teacher, id);
    throw new AppError(409, 'Only a draft can be deleted.');
  }

  publish(teacher, id) {
    return this.db.tx(async (query) => {
      const exam = await this.#exam(query, teacher, id, 'for update');
      if (exam.publishedAt) return;
      if (!exam.picks.length) throw new AppError(409, 'Add at least one question first.');
      if (exam.closesAt <= this.now()) throw new AppError(409, 'The closing time has passed. Choose a later one.');
      const bank = await query('select id, topic, kind, body from questions where teacher_id = $1 and id = any($2::uuid[])', [teacher.id, exam.picks.map((pick) => pick.questionId)]);
      const rows = exam.picks.map((pick, position) => {
        const question = bank.find((q) => q.id === pick.questionId);
        if (!question) throw new AppError(409, `Question ${position + 1} was deleted from your bank. Remove it from the exam.`);
        const { topic, kind, body } = question;
        return { id: randomUUID(), exam_id: id, position, kind, topic, body, marks: pick.marks, penalty: kind === 'written' ? 0 : pick.penalty };
      });
      await query('insert into exam_questions select * from jsonb_populate_recordset(null::exam_questions, $1::jsonb)', [JSON.stringify(rows)]);
      await query('update exams set published_at = $2, code = $3 where id = $1', [id, this.now(), newCode()]);
    });
  }

  /** Back to a draft, only while nobody has started. The old code stops working. */
  unpublish(teacher, id) {
    return this.db.tx(async (query) => {
      const exam = await this.#exam(query, teacher, id, 'for update');
      if (exam.releasedAt) throw new AppError(409, 'The results are out, so this exam cannot change.');
      const [started] = await query('select 1 from attempts where exam_id = $1 limit 1', [id]);
      if (started) throw new AppError(409, 'A student has already started, so this exam cannot change.');
      await query('delete from exam_questions where exam_id = $1', [id]);
      await query('update exams set published_at = null, code = null where id = $1', [id]);
    });
  }

  /** Close now. Papers still being written are collected with what was saved. */
  async endNow(teacher, id) {
    const now = this.now();
    await this.db.tx(async (query) => {
      const exam = await this.#exam(query, teacher, id, 'for update');
      if (!exam.publishedAt) throw new AppError(409, 'This exam is still a draft.');
      if (exam.closesAt <= now) return;
      if (exam.opensAt > now) throw new AppError(409, 'This exam has not opened yet. Take it back to a draft instead.');
      await query('update exams set closes_at = $2 where id = $1', [id, now]);
      await query('update attempts set due_at = $2 where exam_id = $1 and submitted_at is null and due_at > $2', [id, now]);
    });
    // Outside that lock and one by one, in the same order as every other hand-in.
    for (const { id: attemptId } of await this.db.query('select id from attempts where exam_id = $1 and submitted_at is null', [id])) {
      await finishAttempt(this.db, attemptId, { now, force: true });
    }
  }

  async release(teacher, id) {
    await finishOverdue(this.db, this.now(), { examId: id });
    await this.db.tx(async (query) => {
      const exam = await this.#exam(query, teacher, id, 'for update');
      if (!exam.publishedAt || exam.closesAt > this.now()) throw new AppError(409, 'Results can go out once the exam has closed.');
      const [{ papers, open, unmarked }] = await query(
        `select (select count(*)::int from attempts where exam_id = $1) as papers,
           (select count(*)::int from attempts where exam_id = $1 and submitted_at is null) as open,
           (select count(*)::int from answers n join attempts a on a.id = n.attempt_id where a.exam_id = $1 and n.marks is null) as unmarked`,
        [id],
      );
      if (!papers) throw new AppError(409, 'Nobody took this exam, so there are no results.');
      if (open) throw new AppError(409, 'The last papers are still coming in. Try again in a few seconds.');
      if (unmarked) throw new AppError(409, `${unmarked} written ${unmarked === 1 ? 'answer still needs' : 'answers still need'} your marks.`);
      await query('update exams set released_at = coalesce(released_at, $2) where id = $1', [id, this.now()]);
    });
  }

  // Results

  async results(teacher, id) {
    await finishOverdue(this.db, this.now(), { examId: id });
    const exam = await this.exam(teacher, id);
    const attempts = await this.db.query(
      `select a.id, s.name, s.email, a.started_at as "startedAt", a.due_at as "dueAt", a.submitted_at as "submittedAt", a.ended_by as "endedBy",
         (select coalesce(sum(marks), 0) from answers where attempt_id = a.id) as score,
         (select count(*)::int from answers where attempt_id = a.id and marks is null and a.submitted_at is not null) as "toMark",
         (select count(*)::int from answers where attempt_id = a.id and response is not null) as answered,
         (select count(*)::int from absences where attempt_id = a.id) as "timesAway",
         (select coalesce(sum(extract(epoch from coalesce(back_at, $2) - left_at)), 0)::int from absences where attempt_id = a.id) as "secondsAway"
       from attempts a join accounts s on s.id = a.student_id where a.exam_id = $1 order by lower(s.name), a.id`,
      [id, this.now()],
    );
    const stats = await this.db.query(
      `select n.question_id as id, avg(n.marks) as average, count(*) filter (where n.marks = q.marks)::int as "full",
         count(*) filter (where n.response is null)::int as blank, count(*)::int as papers
       from answers n join attempts a on a.id = n.attempt_id join exam_questions q on q.id = n.question_id
       where a.exam_id = $1 and a.submitted_at is not null group by n.question_id`,
      [id],
    );
    return { exam, attempts, stats, now: this.now() };
  }

  /** Written answers without names, one question at a time, so the marks are for the answer and not the person. */
  async marking(teacher, id) {
    await this.#exam(this.db.query, teacher, id);
    return this.db.query(
      `select n.attempt_id as "attemptId", n.question_id as "questionId", n.response, n.marks, q.marks as "outOf", q.body
       from answers n join attempts a on a.id = n.attempt_id join exam_questions q on q.id = n.question_id
       where a.exam_id = $1 and a.submitted_at is not null and q.kind = 'written' and n.response is not null
       order by q.position, md5(n.attempt_id::text)`,
      [id],
    );
  }

  async setMarks(teacher, attemptId, questionId, marks) {
    const [row] = await this.db.query(
      `select q.marks, q.penalty, a.submitted_at as "submittedAt" from answers n join exam_questions q on q.id = n.question_id
       join attempts a on a.id = n.attempt_id join exams e on e.id = a.exam_id
       where n.attempt_id = $1 and n.question_id = $2 and e.teacher_id = $3`,
      [attemptId, questionId, teacher.id],
    );
    if (!row?.submittedAt) throw new AppError(404, 'This answer is not ready to mark.');
    if (marks > row.marks || marks < -row.penalty) throw new AppError(400, `Give between ${0 - row.penalty || 0} and ${row.marks} marks.`);
    await this.db.query('update answers set marks = $3, by_hand = true where attempt_id = $1 and question_id = $2', [attemptId, questionId, marks]);
  }

  async paper(teacher, attemptId) {
    const [attempt] = await this.db.query(
      `select a.id, a.exam_id as "examId", s.name, e.title, a.started_at as "startedAt", a.submitted_at as "submittedAt", a.ended_by as "endedBy", e.released_at as "releasedAt"
       from attempts a join exams e on e.id = a.exam_id join accounts s on s.id = a.student_id where a.id = $1 and e.teacher_id = $2`,
      [attemptId, teacher.id],
    );
    if (!attempt) throw new AppError(404, 'This paper does not exist.');
    if (!attempt.submittedAt) throw new AppError(409, 'This paper has not been handed in yet.');
    const absences = await this.db.query('select left_at as "leftAt", back_at as "backAt" from absences where attempt_id = $1 order by left_at', [attemptId]);
    return { ...attempt, absences, questions: await markedQuestions(this.db, attemptId) };
  }
}
