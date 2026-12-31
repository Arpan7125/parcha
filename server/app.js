import { fileURLToPath } from 'node:url';
import express from 'express';
import helmet from 'helmet';
import { ipKeyGenerator, rateLimit } from 'express-rate-limit';
import * as accounts from './core/accounts.js';
import { AppError } from './core/errors.js';
import { finishOverdue, Papers } from './core/papers.js';
import { DEMO_LIMITS, LIMITS, Teaching } from './core/teaching.js';
import { Visitors } from './demo/visitors.js';
import * as schemas from './schemas.js';

const WEB = fileURLToPath(new URL('../web/dist', import.meta.url));

export function createApp({ db, demo = false, trustProxyHops = 0, now = () => new Date(), limits = {} }) {
  const app = express();
  const teaching = new Teaching({ db, now, limits: demo ? DEMO_LIMITS : LIMITS });
  const papers = new Papers({ db, now });
  const visitors = demo ? new Visitors({ db }) : null;

  app.set('trust proxy', trustProxyHops);
  app.disable('x-powered-by');
  app.use(helmet({ contentSecurityPolicy: { directives: { fontSrc: ["'self'"], styleSrc: ["'self'"], upgradeInsecureRequests: null } } }));

  const limit = (perWindow, windowMs, message, keyGenerator, more) => rateLimit({
    limit: perWindow, windowMs, standardHeaders: 'draft-8', legacyHeaders: false, message: { error: message }, ...(keyGenerator && { keyGenerator }), ...more,
  });
  const QUARTER = 15 * 60_000;
  const perPerson = (req) => req.account.id;
  const body = (schema) => (req, res, next) => {
    const result = schema.safeParse(req.body ?? {});
    if (!result.success) throw new AppError(400, result.error.issues[0].message);
    req.input = result.data;
    next();
  };

  const api = express.Router();
  // A whole class can share one address, so the tight limits count people and not addresses.
  // Signed-in people do not count towards their address, so one of them cannot block the others.
  api.use(async (req, res, next) => {
    const [, token] = /^Bearer ([0-9a-f]{64})$/.exec(req.get('authorization') ?? '') ?? [];
    const account = token && await accounts.accountForToken(db, token);
    if (account) Object.assign(req, { account, token });
    next();
  });
  api.use(limit(limits.address ?? 3000, 60_000, 'Too many requests from your network. Wait a minute.', undefined, { skip: (req) => Boolean(req.account) }));
  api.use(express.json({ limit: '100kb' }));

  // Open to everyone

  api.get('/config', (req, res) => res.json({ demo }));
  if (demo) {
    api.post('/demo', limit(limits.entry ?? 20, QUARTER, 'Too many demos from your network. Wait 15 minutes.'), body(schemas.demo), async (req, res) => {
      res.status(201).json(await visitors.start(req.ip));
    });
  } else {
    api.post('/register', limit(limits.register ?? 150, QUARTER, 'Too many new accounts from your network. Wait 15 minutes.'), body(schemas.register), async (req, res) => {
      res.status(201).json({ token: await accounts.register(db, req.input) });
    });
    api.post(
      '/sign-in',
      limit(limits.signIn ?? 300, QUARTER, 'Too many sign-ins from your network. Wait 15 minutes.'),
      body(schemas.signIn),
      // Only wrong passwords count: a few for one address, and more in all, for guesses spread over many addresses.
      limit(limits.entry ?? 10, 5 * 60_000, 'Too many wrong passwords. Wait 5 minutes.', (req) => `${ipKeyGenerator(req.ip)} ${req.input.email}`, { skipSuccessfulRequests: true }),
      limit(limits.email ?? 60, QUARTER, 'Too many wrong passwords. Wait 15 minutes.', (req) => req.input.email, { skipSuccessfulRequests: true }),
      async (req, res) => res.json({ token: await accounts.signIn(db, req.input) }),
    );
  }

  // Signed in

  api.use((req, res, next) => {
    if (!req.account) throw new AppError(401, demo ? 'This demo has ended. Start a new one.' : 'Please sign in again.');
    visitors?.touch(req.account.demoId);
    next();
  });
  api.use(limit(limits.person ?? 300, 60_000, 'Too many requests. Wait a minute.', perPerson));
  const only = (role) => (req, res, next) => {
    if (req.account.role !== role) throw new AppError(403, `Only a ${role} can do this.`);
    next();
  };
  const send = (action) => async (req, res) => { res.json(await action(req) ?? { ok: true }); };

  api.get('/me', send(({ account }) => ({ name: account.name, role: account.role })));
  api.post('/sign-out', send(async (req) => {
    if (visitors) await visitors.drop(req.account.demoId);
    else await accounts.closeSession(db, req.token);
  }));

  const routesFor = (role) => {
    const router = express.Router();
    const check = (req, res, next, value) => next(schemas.id.safeParse(value).success ? undefined : new AppError(404, 'Not found'));
    router.param('id', check);
    router.param('questionId', check);
    router.use(only(role));
    api.use(`/${role}`, router);
    return router;
  };

  const teacher = routesFor('teacher');
  teacher.get('/questions', send((req) => teaching.questions(req.account)));
  teacher.post('/questions', body(schemas.question), send((req) => teaching.addQuestion(req.account, req.input)));
  teacher.put('/questions/:id', body(schemas.question), send((req) => teaching.editQuestion(req.account, req.params.id, req.input)));
  teacher.delete('/questions/:id', send((req) => teaching.deleteQuestion(req.account, req.params.id)));
  teacher.get('/exams', send((req) => teaching.exams(req.account)));
  teacher.post('/exams', body(schemas.exam), send((req) => teaching.addExam(req.account, req.input)));
  teacher.get('/exams/:id', send((req) => teaching.exam(req.account, req.params.id)));
  teacher.put('/exams/:id', body(schemas.exam), send((req) => teaching.editExam(req.account, req.params.id, req.input)));
  teacher.delete('/exams/:id', send((req) => teaching.deleteExam(req.account, req.params.id)));
  teacher.post('/exams/:id/publish', limit(limits.publish ?? 20, 60_000, 'Too many exams published at once. Wait a minute.', perPerson), send((req) => teaching.publish(req.account, req.params.id)));
  teacher.post('/exams/:id/unpublish', send((req) => teaching.unpublish(req.account, req.params.id)));
  teacher.post('/exams/:id/end', send((req) => teaching.endNow(req.account, req.params.id)));
  teacher.post('/exams/:id/release', send((req) => teaching.release(req.account, req.params.id)));
  teacher.get('/exams/:id/results', send((req) => teaching.results(req.account, req.params.id)));
  teacher.get('/exams/:id/marking', send((req) => teaching.marking(req.account, req.params.id)));
  teacher.get('/papers/:id', send((req) => teaching.paper(req.account, req.params.id)));
  teacher.put('/papers/:id/marks/:questionId', body(schemas.marks), send((req) => teaching.setMarks(req.account, req.params.id, req.params.questionId, req.input.marks)));

  const student = routesFor('student');
  const codes = limit(limits.codes ?? 30, 5 * 60_000, 'Too many wrong codes. Wait 5 minutes.', perPerson, {
    skipSuccessfulRequests: true, requestWasSuccessful: (req, res) => res.statusCode !== 404,
  });
  student.get('/papers', send((req) => papers.mine(req.account)));
  student.post('/look-up', codes, body(schemas.code), send((req) => papers.lookUp(req.account, req.input.code)));
  student.post('/start', codes, body(schemas.code), send((req) => papers.start(req.account, req.input.code)));
  student.get('/papers/:id', send((req) => papers.paper(req.account, req.params.id)));
  student.put('/papers/:id/answers/:questionId', body(schemas.answer), send((req) => papers.save(req.account, req.params.id, req.params.questionId, req.input.response)));
  student.post('/papers/:id/away', body(schemas.away), send((req) => papers.away(req.account, req.params.id, req.input.away)));
  student.post('/papers/:id/hand-in', send((req) => papers.handIn(req.account, req.params.id)));
  student.get('/papers/:id/result', send((req) => papers.result(req.account, req.params.id)));
  api.use(() => { throw new AppError(404, 'Not found'); });

  app.get('/health', async (req, res) => {
    await db.query('select 1');
    res.json({ ok: true, demo });
  });
  app.use('/api', (req, res, next) => { res.set('cache-control', 'no-store'); next(); }, api);
  app.use(express.static(WEB));
  app.use((req, res) => res.status(404).json({ error: 'Not found' }));
  // eslint-disable-next-line no-unused-vars
  app.use((error, req, res, next) => {
    const status = error.status >= 400 && error.status < 500 ? error.status : 500;
    if (status === 500) console.error(error);
    res.status(status).json({ error: error instanceof AppError ? error.message : status === 500 ? 'Something went wrong on our side.' : 'The request could not be read.' });
  });

  let running = Promise.resolve();
  let busy = false;
  const every = (ms, work) => setInterval(() => {
    if (busy) return;
    busy = true;
    running = work().catch((error) => console.error(error)).finally(() => { busy = false; });
  }, ms).unref();
  const timers = [
    every(5000, () => finishOverdue(db, now())),
    every(61_000, async () => { await (visitors ? visitors.clear() : accounts.clearOldSessions(db)); }),
  ];
  return { app, async stop() { timers.forEach(clearInterval); await running; } };
}
