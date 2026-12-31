import assert from 'node:assert/strict';
import { test } from 'node:test';
import { finishAttempt, finishOverdue, GRACE_MS } from '../server/core/papers.js';
import { MINUTE, onEachDatabase, QUESTIONS, refused } from './helpers.js';

onEachDatabase('exams', (setup, db) => {
  test('a full exam: start, answer, hand in, mark, send out', async () => {
    const t = await setup();
    const student = await t.person('student', 'Asha');
    const exam = await t.exam(['single', 'multi', 'number', 'short', 'written']);
    const s = await t.sit(exam, student);
    await s.answer('single', ['yes']);
    await s.answer('multi', ['a']);
    await s.answer('number', '3.14');
    await s.answer('written', 'my reasons');
    await t.papers.handIn(student, s.id);
    assert.deepEqual(await s.marksOf(), { single: 2, multi: -0.5, number: 2, short: 0, written: null });

    assert.equal((await t.papers.result(student, s.id)).questions, null, 'no marks before the results are out');
    assert.equal((await t.papers.mine(student))[0].score, null);
    await assert.rejects(t.teaching.release(t.teacher, exam.id), refused(409, /closed/));
    t.pass(121 * MINUTE);
    await assert.rejects(t.teaching.release(t.teacher, exam.id), refused(409, /1 written answer still needs/));
    const [waiting] = await t.teaching.marking(t.teacher, exam.id);
    assert.equal(waiting.name, undefined);
    await assert.rejects(t.teaching.setMarks(t.teacher, waiting.attemptId, waiting.questionId, 2.25), refused(400));
    await t.teaching.setMarks(t.teacher, waiting.attemptId, waiting.questionId, 1.5);
    await t.teaching.release(t.teacher, exam.id);

    const result = await t.papers.result(student, s.id);
    assert.equal(result.questions.reduce((sum, q) => sum + q.marks, 0), 5);
    assert.deepEqual(result.questions.map((q) => q.kind), ['single', 'multi', 'number', 'short', 'written']);
    assert.equal(result.questions[4].key.guide, 'secret guide');
    const { attempts, stats } = await t.teaching.results(t.teacher, exam.id);
    assert.equal(attempts[0].score, 5);
    assert.equal(stats.find((r) => r.id === result.questions[0].id).full, 1);
  });

  test('the clock is the server\'s: saves stop after the time and a short grace period', async () => {
    const t = await setup();
    const student = await t.person('student');
    const s = await t.sit(await t.exam(['single']), student);
    t.pass(30 * MINUTE + GRACE_MS - 1);
    assert.ok((await s.answer('single', ['yes'])).msLeft < 0);
    t.pass(1);
    await assert.rejects(s.answer('single', ['no']), refused(409, /Time is up/));
    await finishOverdue(db, t.now());
    const row = await s.row();
    assert.equal(row.ended_by, 'time');
    assert.equal(row.submitted_at.getTime(), row.due_at.getTime());
    assert.deepEqual(await s.marksOf(), { single: 2 });
  });

  test('starting late gives only the time until the exam closes', async () => {
    const t = await setup();
    const exam = await t.exam(['single']);
    t.pass(110 * MINUTE);
    const s = await t.sit(exam, await t.person('student'));
    assert.equal(s.paper.msLeft, 10 * MINUTE);
  });

  test('an exam cannot start before it opens or after it closes', async () => {
    const t = await setup();
    const student = await t.person('student');
    const exam = await t.exam(['single'], { opensAt: new Date(t.clock.ms + MINUTE) });
    await assert.rejects(t.papers.start(student, exam.code), refused(409, /not opened/));
    t.pass(120 * MINUTE);
    await assert.rejects(t.papers.start(student, exam.code), refused(409, /closed/));
  });

  test('one try each: many starts at once give one paper with one clock', async () => {
    const t = await setup();
    const student = await t.person('student');
    const exam = await t.exam(['single']);
    const starts = await Promise.all(Array.from({ length: 8 }, () => t.papers.start(student, exam.code)));
    assert.equal(new Set(starts.map((s) => s.id)).size, 1);
    t.pass(5 * MINUTE);
    assert.equal((await t.papers.paper(student, starts[0].id)).msLeft, 25 * MINUTE);
    await t.papers.handIn(student, starts[0].id);
    assert.equal((await t.papers.start(student, exam.code)).id, starts[0].id, 'no second try');
    assert.equal((await t.papers.paper(student, starts[0].id)).handedIn, true);
  });

  test('handing in while answers are still arriving marks exactly what was stored', async () => {
    const t = await setup();
    const exam = await t.exam(['single']);
    for (let round = 0; round < 12; round += 1) {
      const student = await t.person('student');
      const s = await t.sit(exam, student);
      await s.answer('single', ['no']);
      await Promise.allSettled([s.answer('single', ['yes']), t.papers.handIn(student, s.id), t.papers.handIn(student, s.id)]);
      const [stored] = await db.query('select response, marks from answers where attempt_id = $1', [s.id]);
      const right = s.find('single').options.find((o) => o.text === 'yes').id;
      assert.equal(stored.marks, stored.response[0] === right ? 2 : -0.5);
    }
  });

  test('marks given by hand survive a second hand-in', async () => {
    const t = await setup();
    const student = await t.person('student');
    const exam = await t.exam(['written']);
    const s = await t.sit(exam, student);
    await s.answer('written', 'text');
    await t.papers.handIn(student, s.id);
    await t.teaching.setMarks(t.teacher, s.id, s.find('written').id, 2);
    await t.papers.handIn(student, s.id);
    await finishAttempt(db, s.id, { now: t.now(), force: true });
    assert.deepEqual(await s.marksOf(), { written: 2 });
  });

  test('ending early collects open papers and lets nobody else in', async () => {
    const t = await setup();
    const exam = await t.exam(['single']);
    const student = await t.person('student');
    const s = await t.sit(exam, student);
    await s.answer('single', ['yes']);
    t.pass(MINUTE);
    await t.teaching.endNow(t.teacher, exam.id);
    assert.equal((await s.row()).ended_by, 'time');
    await assert.rejects(s.answer('single', ['no']), refused(409));
    await assert.rejects(t.papers.start(await t.person('student'), exam.code), refused(409, /closed/));
    await t.teaching.release(t.teacher, exam.id);
    assert.equal((await t.papers.mine(student))[0].score, 2);
  });

  test('editing or deleting a bank question does not touch a published exam', async () => {
    const t = await setup();
    const exam = await t.exam(['single']);
    const questionId = exam.picks[0].questionId;
    await t.teaching.editQuestion(t.teacher, questionId, { ...QUESTIONS.short, text: 'Changed' });
    await t.teaching.deleteQuestion(t.teacher, questionId);
    assert.equal((await t.teaching.exam(t.teacher, exam.id)).questions[0].body.text, 'Pick one');
  });

  test('a published exam is fixed, and goes back to a draft only while nobody has started', async () => {
    const t = await setup();
    const exam = await t.exam(['single']);
    await assert.rejects(t.teaching.editExam(t.teacher, exam.id, t.examInput([])), refused(409));
    await assert.rejects(t.teaching.deleteExam(t.teacher, exam.id), refused(409));
    await t.teaching.unpublish(t.teacher, exam.id);
    await assert.rejects(t.papers.start(await t.person('student'), exam.code), refused(404), 'the old code is dead');
    await t.teaching.publish(t.teacher, exam.id);
    const again = await t.teaching.exam(t.teacher, exam.id);
    await t.papers.start(await t.person('student'), again.code);
    await assert.rejects(t.teaching.unpublish(t.teacher, exam.id), refused(409, /already started/));
  });

  test('a start and a take-back at the same moment never leave a paper without questions', async () => {
    const t = await setup();
    for (let round = 0; round < 10; round += 1) {
      const exam = await t.exam(['single']);
      const student = await t.person('student');
      const [started, taken] = await Promise.allSettled([t.papers.start(student, exam.code), t.teaching.unpublish(t.teacher, exam.id)]);
      assert.notEqual(started.status, taken.status);
      if (started.value) assert.equal((await t.papers.paper(student, started.value.id)).questions.length, 1);
    }
  });

  test('results go out only for an exam somebody took, and never open a later one', async () => {
    const t = await setup();
    const empty = await t.exam(['single']);
    t.pass(121 * MINUTE);
    await assert.rejects(t.teaching.release(t.teacher, empty.id), refused(409, /Nobody took/));
    const exam = await t.exam(['single']);
    const s = await t.sit(exam, await t.person('student'));
    t.pass(121 * MINUTE);
    await t.teaching.release(t.teacher, exam.id);
    assert.ok((await s.row()).submitted_at);
    await assert.rejects(t.teaching.unpublish(t.teacher, exam.id), refused(409, /results are out/));
  });

  test('publishing needs questions that still exist and a closing time ahead', async () => {
    const t = await setup();
    const empty = await t.teaching.addExam(t.teacher, t.examInput([]));
    await assert.rejects(t.teaching.publish(t.teacher, empty.id), refused(409, /at least one/));
    const { id: questionId } = await t.teaching.addQuestion(t.teacher, QUESTIONS.short);
    const draft = await t.teaching.addExam(t.teacher, t.examInput([{ questionId, marks: 1, penalty: 0 }]));
    await t.teaching.deleteQuestion(t.teacher, questionId);
    await assert.rejects(t.teaching.publish(t.teacher, draft.id), refused(409, /Question 1 was deleted/));
    t.pass(121 * MINUTE);
    await assert.rejects(t.teaching.publish(t.teacher, draft.id), refused(409, /closing time/));
  });

  test('teachers and students cannot reach what is not theirs', async () => {
    const t = await setup();
    const student = await t.person('student');
    const exam = await t.exam(['single', 'written']);
    const s = await t.sit(exam, student);
    await s.answer('written', 'mine');
    const [otherTeacher, otherStudent] = [await t.person('teacher'), await t.person('student')];
    const gone = refused(404);
    await assert.rejects(t.papers.paper(otherStudent, s.id), gone);
    await assert.rejects(t.papers.save(otherStudent, s.id, s.find('written').id, 'x'), gone);
    await assert.rejects(t.papers.handIn(otherStudent, s.id), gone);
    await assert.rejects(t.papers.away(otherStudent, s.id, true), gone);
    await t.papers.handIn(student, s.id);
    await assert.rejects(t.papers.result(otherStudent, s.id), gone);
    for (const action of ['exam', 'publish', 'unpublish', 'endNow', 'release', 'results', 'marking', 'deleteExam']) await assert.rejects(t.teaching[action](otherTeacher, exam.id), gone, action);
    await assert.rejects(t.teaching.paper(otherTeacher, s.id), gone);
    await assert.rejects(t.teaching.setMarks(otherTeacher, s.id, s.find('written').id, 1), gone);
    await assert.rejects(t.teaching.editQuestion(otherTeacher, exam.picks[0].questionId, QUESTIONS.short), gone);
    const stolen = await t.teaching.addExam(otherTeacher, t.examInput([{ questionId: exam.picks[0].questionId, marks: 1, penalty: 0 }]));
    await assert.rejects(t.teaching.publish(otherTeacher, stolen.id), refused(409, /deleted from your bank/));
    const another = await t.exam(['short']);
    await assert.rejects(t.papers.save(student, s.id, another.questions[0].id, 'x'), refused(409));
  });

  test('leaving the page is timed by the server and closed at the hand-in', async () => {
    const t = await setup();
    const student = await t.person('student');
    const exam = await t.exam(['single']);
    const s = await t.sit(exam, student);
    await t.papers.away(student, s.id, true);
    await t.papers.away(student, s.id, true);
    t.pass(20_000);
    assert.equal((await t.papers.away(student, s.id, false)).timesAway, 1);
    await t.papers.away(student, s.id, false);
    t.pass(1000);
    await t.papers.away(student, s.id, true);
    t.pass(5000);
    await t.papers.handIn(student, s.id);
    t.pass(60_000);
    const [row] = (await t.teaching.results(t.teacher, exam.id)).attempts;
    assert.deepEqual([row.timesAway, row.secondsAway], [2, 25]);
  });
});
