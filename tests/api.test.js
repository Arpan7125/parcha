import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { createApp } from '../server/app.js';
import { openInMemory } from '../server/db.js';
import { Visitors } from '../server/demo/visitors.js';
import { QUESTIONS } from './helpers.js';

async function serve(options) {
  const db = await openInMemory();
  const { app, stop } = createApp({ db, ...options });
  const server = app.listen(0);
  after(async () => { server.closeAllConnections(); server.close(); await stop(); await db.close(); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (path, { token, body, method = body ? 'POST' : 'GET', headers, raw } = {}) => {
    const response = await fetch(base + path, { method, body: raw ?? (body && JSON.stringify(body)), headers: { 'content-type': 'application/json', ...(token && { authorization: `Bearer ${token}` }), ...headers } });
    const text = await response.text();
    return { status: response.status, headers: response.headers, body: text.startsWith('{') || text.startsWith('[') ? JSON.parse(text) : text };
  };
  return { db, call };
}
const PASSWORD = 'a long enough one';
const join = async (call, role, email) => (await call('/api/register', { body: { role, name: 'Test Person', email, password: PASSWORD } })).body.token;

test('accounts: register, sign in, sign out', async () => {
  const { call, db } = await serve();
  const token = await join(call, 'teacher', 'T@Example.com');
  assert.deepEqual((await call('/api/me', { token })).body, { name: 'Test Person', role: 'teacher' });
  assert.equal((await call('/api/register', { body: { role: 'student', name: 'Copy', email: 't@example.com', password: PASSWORD } })).status, 409);
  assert.equal((await call('/api/register', { body: { role: 'admin', name: 'X Y', email: 'x@example.com', password: PASSWORD } })).status, 400);
  assert.equal((await call('/api/sign-in', { body: { email: 't@example.com', password: 'wrong' } })).status, 401);
  assert.equal((await call('/api/sign-in', { body: { email: 'nobody@example.com', password: 'wrong' } })).status, 401);
  const second = (await call('/api/sign-in', { body: { email: ' T@example.com', password: PASSWORD } })).body.token;
  await call('/api/sign-out', { token, method: 'POST' });
  assert.equal((await call('/api/me', { token })).status, 401);
  assert.equal((await call('/api/me', { token: second })).status, 200);
  const stored = JSON.stringify(await db.query('select * from accounts, sessions'));
  assert.ok(!stored.includes(PASSWORD) && !stored.includes(second));
});

test('each side has its own routes, and nothing works without signing in', async () => {
  const { call } = await serve();
  const teacher = await join(call, 'teacher', 't@example.com');
  const student = await join(call, 'student', 's@example.com');
  for (const path of ['/api/me', '/api/teacher/exams', '/api/student/papers']) assert.equal((await call(path)).status, 401);
  assert.equal((await call('/api/teacher/questions', { token: student })).status, 403);
  assert.equal((await call('/api/student/papers', { token: teacher })).status, 403);
  assert.equal((await call('/api/demo', { method: 'POST' })).status, 401, 'no demo on the real server');
});

test('an exam over HTTP, and the paper holds no answers', async () => {
  const { call } = await serve();
  const teacher = await join(call, 'teacher', 't@example.com');
  const student = await join(call, 'student', 's@example.com');
  const picks = [];
  for (const question of Object.values(QUESTIONS)) picks.push({ questionId: (await call('/api/teacher/questions', { token: teacher, body: question })).body.id, marks: 1, penalty: 0.25 });
  const exam = { title: 'Over HTTP', instructions: '', minutes: 20, opensAt: new Date().toISOString(), closesAt: new Date(Date.now() + 3_600_000).toISOString(), picks };
  const { id } = (await call('/api/teacher/exams', { token: teacher, body: exam })).body;
  assert.equal((await call(`/api/teacher/exams/${id}/publish`, { token: teacher, method: 'POST' })).status, 200);
  const { code } = (await call(`/api/teacher/exams/${id}`, { token: teacher })).body;
  const lobby = await call('/api/student/look-up', { token: student, body: { code: code.toLowerCase() } });
  assert.equal(lobby.body.questions, 5);
  assert.ok(!JSON.stringify(lobby.body).includes('Pick one'), 'no questions before the start');
  const paperId = (await call('/api/student/start', { token: student, body: { code } })).body.id;
  const paper = await call(`/api/student/papers/${paperId}`, { token: student });
  assert.equal(paper.headers.get('cache-control'), 'no-store');
  for (const secret of ['correct', 'accepted', 'guide', 'tolerance', '3.14']) assert.ok(!JSON.stringify(paper.body).includes(secret), secret);
  const question = paper.body.questions.find((q) => q.kind === 'written');
  const save = (response) => call(`/api/student/papers/${paperId}/answers/${question.id}`, { token: student, method: 'PUT', body: { response } });
  assert.equal((await save('zero \0 byte')).status, 200);
  assert.equal((await save(['x'])).status, 400);
  assert.equal((await save({ $ne: 1 })).status, 400);
  assert.equal((await call(`/api/student/papers/${paperId}/hand-in`, { token: student, method: 'POST' })).status, 200);
  assert.equal((await save('late')).status, 409);
});

test('bad input is answered with 4xx, never 500', async () => {
  const { call } = await serve();
  const token = await join(call, 'teacher', 't@example.com');
  assert.equal((await call('/api/teacher/exams/not-an-id', { token })).status, 404);
  assert.equal((await call(`/api/teacher/exams/${crypto.randomUUID()}`, { token })).status, 404);
  assert.equal((await call('/api/teacher/questions', { token, method: 'POST', raw: '{oops' })).status, 400);
  assert.equal((await call('/api/teacher/questions', { token, method: 'POST', raw: JSON.stringify({ x: 'y'.repeat(200_000) }) })).status, 413);
  assert.equal((await call('/api/nothing', { token })).status, 404);
  assert.equal((await call('/../package.json')).status, 404);
});

test('sign-in tries are limited per email, so a class behind one address can still get in', async () => {
  const { call } = await serve({ limits: { entry: 3 } });
  await join(call, 'student', 'a@example.com');
  await join(call, 'student', 'b@example.com');
  const attempt = async (email, password) => (await call('/api/sign-in', { body: { email, password } })).status;
  for (let i = 0; i < 3; i += 1) assert.equal(await attempt('a@example.com', 'guess'), 401);
  assert.equal(await attempt('a@example.com', PASSWORD), 429);
  assert.equal(await attempt('b@example.com', PASSWORD), 200);
});

test('correct sign-ins never count as tries, and guesses from many addresses do add up', async () => {
  const { call } = await serve({ trustProxyHops: 1, limits: { entry: 3, email: 5 } });
  await join(call, 'student', 'a@example.com');
  const attempt = async (address, password) => (await call('/api/sign-in', { body: { email: 'a@example.com', password }, headers: { 'x-forwarded-for': address } })).status;
  for (let i = 0; i < 6; i += 1) assert.equal(await attempt('10.0.0.1', PASSWORD), 200);
  for (let i = 0; i < 5; i += 1) assert.equal(await attempt(`10.0.1.${i}`, 'guess'), 401);
  assert.equal(await attempt('10.0.2.1', 'guess'), 429);
});

test('a flood from one address does not stop the signed-in people behind it', async () => {
  const { call } = await serve({ limits: { address: 5 } });
  const token = await join(call, 'student', 'a@example.com');
  for (let i = 0; i < 6; i += 1) await call('/api/config');
  assert.equal((await call('/api/config')).status, 429);
  assert.equal((await call('/api/me', { token: 'f'.repeat(64) })).status, 429);
  assert.equal((await call('/api/student/papers', { token })).status, 200);
});

test('only wrong exam codes count as tries', async () => {
  const { call } = await serve({ demo: true, limits: { codes: 3 } });
  const { student, code } = (await call('/api/demo', { method: 'POST' })).body;
  const lookUp = async (value) => (await call('/api/student/look-up', { token: student, body: { code: value } })).status;
  for (let i = 0; i < 8; i += 1) assert.equal(await lookUp(code), 200);
  for (let i = 0; i < 3; i += 1) assert.equal(await lookUp('AAAAAAAA'), 404);
  assert.equal(await lookUp('AAAAAAAA'), 429);
});

test('demo: private classes that cannot see each other', async () => {
  const { call, db } = await serve({ demo: true });
  const start = async () => (await call('/api/demo', { method: 'POST' })).body;
  const [one, two] = [await start(), await start()];
  const exams = (await call('/api/teacher/exams', { token: one.teacher })).body;
  assert.equal(exams.length, 4);
  assert.ok(exams.some((e) => e.toMark > 0));
  const foreign = await call(`/api/teacher/exams/${exams[0].id}`, { token: two.teacher });
  assert.equal(foreign.status, 404);
  assert.equal((await call('/api/student/look-up', { token: two.student, body: { code: one.code } })).status, 404);
  assert.equal((await call('/api/student/start', { token: two.student, body: { code: one.code } })).status, 404);
  assert.equal((await call('/api/student/start', { token: one.student, body: { code: one.code } })).status, 200);
  assert.equal((await call('/api/register', { body: { role: 'teacher', name: 'Real One', email: 'r@example.com', password: PASSWORD } })).status, 401, 'no accounts in the demo');
  await call('/api/sign-out', { token: one.student, method: 'POST' });
  assert.equal((await call('/api/me', { token: one.teacher })).status, 401);
  assert.equal((await call('/api/me', { token: two.teacher })).status, 200);
  assert.equal((await db.query('select count(*)::int as count from exams'))[0].count, 4, 'the first class is gone');
});

test('demo: one address cannot push out the others, and idle classes are deleted', async () => {
  const db = await openInMemory();
  after(() => db.close());
  const visitors = new Visitors({ db, max: 3, maxEach: 2, idleMs: 0, busyMs: 0 });
  await visitors.start('quiet');
  for (let i = 0; i < 4; i += 1) await visitors.start('greedy');
  assert.deepEqual([...visitors.demos.values()].map((d) => d.address), ['quiet', 'greedy', 'greedy']);
  assert.equal((await db.query('select count(distinct demo_id)::int as count from accounts'))[0].count, 3);
  visitors.busyMs = 60_000;
  await assert.rejects(visitors.start('greedy'), /in use/, 'a class in use is never taken away');
  assert.equal(visitors.demos.size, 3);
  await new Promise((resolve) => { setTimeout(resolve, 5); });
  await visitors.clear();
  assert.equal((await db.query('select count(*)::int as count from accounts'))[0].count, 0);
});
