import assert from 'node:assert/strict';
import { test } from 'node:test';
import { resultsCsv, toCsv } from '../web/src/csv.js';
import { forStudent, layoutOf, mark, readResponse, shuffle, toBody, toNumber } from '../server/core/questions.js';
import * as schemas from '../server/schemas.js';
import { QUESTIONS } from './helpers.js';

const build = (kind, more) => ({ id: kind, kind, marks: 2, penalty: 0.5, body: toBody({ ...QUESTIONS[kind], ...more }) });
const ids = (question, ...texts) => texts.map((text) => question.body.options.find((o) => o.text === text).id);

test('a wrong answer costs the penalty, an empty one costs nothing', () => {
  const single = build('single');
  assert.equal(mark(single, ids(single, 'yes')), 2);
  assert.equal(mark(single, ids(single, 'no')), -0.5);
  assert.equal(mark(single, null), 0);
  assert.ok(Object.is(mark({ ...single, penalty: 0 }, ids(single, 'no')), 0), 'never -0');
});

test('several right options need exactly the right set, in any order', () => {
  const multi = build('multi');
  assert.equal(mark(multi, ids(multi, 'b', 'a')), 2);
  assert.equal(mark(multi, ids(multi, 'a')), -0.5);
  assert.equal(mark(multi, ids(multi, 'a', 'b', 'c')), -0.5);
});

test('numbers allow the tolerance, including its edge', () => {
  const number = build('number');
  for (const right of ['3.14', ' 3.15 ', '3.13', '+3.14', '314e-2']) assert.equal(mark(number, right), 2, right);
  for (const wrong of ['3.16', '3,14', '22/7', 'pi', 'Infinity', '0x3']) assert.equal(mark(number, wrong), -0.5, wrong);
  assert.equal(toNumber('−5'), -5);
  const big = build('number', { value: 2 ** 32, tolerance: 0 });
  assert.equal(mark(big, '4294967296'), 2);
  assert.equal(mark(big, '4294967295'), -0.5);
  assert.equal(mark(build('number', { value: 0.3, tolerance: 0 }), String(0.1 + 0.2)), 2);
});

test('short answers ignore case, spaces and a final full stop', () => {
  const short = build('short');
  for (const right of ['dns', ' DNS. ', 'domain  name\nsystem', 'ＤＮＳ']) assert.equal(mark(short, right), 2, right);
  assert.equal(mark(short, 'DNS server'), -0.5);
});

test('written answers wait for a person, unless they are empty', () => {
  assert.equal(mark(build('written'), 'because'), null);
  assert.equal(mark(build('written'), null), 0);
});

test('answers that do not fit the question are refused', () => {
  const single = build('single');
  assert.equal(readResponse(single, ids(single, 'yes', 'no')), undefined);
  assert.equal(readResponse(single, ['made-up']), undefined);
  assert.equal(readResponse(single, 'yes'), undefined);
  assert.equal(readResponse(build('multi'), [...ids(single, 'yes')]), undefined);
  assert.equal(readResponse(build('short'), ['x']), undefined);
  assert.equal(readResponse(build('short'), 'x'.repeat(201)), undefined);
  assert.equal(readResponse(build('short'), '   '), null);
  assert.equal(readResponse(build('written'), 'a\0b\ud800'), 'ab\ufffd');
});

test('a student never receives the key', () => {
  for (const kind of Object.keys(QUESTIONS)) {
    const question = build(kind);
    const [{ options }] = layoutOf([question]);
    const seen = JSON.stringify(forStudent(question, options));
    for (const secret of ['correct', 'accepted', 'guide', 'tolerance', '3.14', 'Domain']) assert.ok(!seen.includes(secret), `${kind}: ${secret}`);
  }
});

test('shuffling keeps every item and reaches every order', () => {
  const orders = new Set(Array.from({ length: 300 }, () => shuffle([1, 2, 3]).join('')));
  assert.equal(orders.size, 6);
});

test('question and exam forms are checked', () => {
  const bad = (schema, value) => assert.equal(schema.safeParse(value).success, false);
  const { single, multi, short } = QUESTIONS;
  assert.ok(schemas.question.safeParse(single).success);
  bad(schemas.question, { ...single, options: single.options.map((o) => ({ ...o, correct: true })) });
  bad(schemas.question, { ...multi, options: multi.options.map((o) => ({ ...o, correct: false })) });
  bad(schemas.question, { ...single, options: [{ text: 'x', correct: true }, { text: 'x', correct: false }] });
  bad(schemas.question, { ...short, accepted: ['DNS', 'dns'] });
  const exam = { title: 'T', instructions: '', minutes: 30, opensAt: '2027-01-01T10:00:00Z', closesAt: '2027-01-01T11:00:00Z', picks: [] };
  assert.ok(schemas.exam.safeParse(exam).success);
  bad(schemas.exam, { ...exam, closesAt: exam.opensAt });
  bad(schemas.exam, { ...exam, minutes: 0 });
  bad(schemas.exam, { ...exam, picks: [{ questionId: crypto.randomUUID(), marks: 1, penalty: 2 }] });
  bad(schemas.exam, { ...exam, picks: [{ questionId: crypto.randomUUID(), marks: 0.3, penalty: 0 }] });
  assert.equal(schemas.code.parse({ code: ' abcd-2345 ' }).code, 'ABCD2345');
});

test('the CSV cannot carry a formula or break its columns', () => {
  assert.equal(toCsv([['=1+1', '@x', 'a,"b"', -2, null]]), '\uFEFF\'=1+1,\'@x,"a,""b""",-2,\r\n');
  const csv = resultsCsv({ exam: { questions: [{ marks: 2 }, { marks: 1 }] }, attempts: [{ name: '=HYPERLINK("x")', score: -0.5, submittedAt: '2027-01-01T10:00:00Z', timesAway: 0 }] });
  assert.match(csv, /"'=HYPERLINK\(""x""\)",,-0.5,3/);
});
