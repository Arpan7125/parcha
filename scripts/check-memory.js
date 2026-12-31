// The demo has to stay under the 512 MB of a free server, also when a few visitors fill it on purpose.
import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { DEMO_LIMITS, Teaching } from '../server/core/teaching.js';
import { openInMemory } from '../server/db.js';
import { Visitors } from '../server/demo/visitors.js';

const MAX_MB = 460;
const db = await openInMemory();
const visitors = new Visitors({ db });
const teaching = new Teaching({ db, limits: DEMO_LIMITS });
const text = () => randomBytes(1500).toString('base64');
const report = async (label) => {
  const status = await readFile('/proc/self/status', 'utf8').catch(() => '');
  const peak = Number(/VmHWM:\s+(\d+)/.exec(status)?.[1] ?? process.memoryUsage().rss / 1024) / 1024;
  console.log(`${label}: ${Math.round(process.memoryUsage().rss / 2 ** 20)} MB now, ${Math.round(peak)} MB at most`);
  return peak;
};

await report('Started');
for (let i = 0; i < visitors.max; i += 1) await visitors.start(`visitor ${i}`);
await report(`${visitors.max} classes`);

const greedy = await db.query("select id from accounts where role = 'teacher' limit 8");
for (const teacher of greedy) {
  const picks = [];
  const bank = (await teaching.questions(teacher)).length;
  for (let i = bank; i < DEMO_LIMITS.questions; i += 1) {
    picks.push({ questionId: (await teaching.addQuestion(teacher, { kind: 'written', topic: 'x', text: text(), guide: text() })).id, marks: 1, penalty: 0 });
  }
  const exam = { title: 'x', instructions: '', minutes: 5, opensAt: new Date(), closesAt: new Date(Date.now() + 3_600_000), picks };
  for (let i = (await teaching.exams(teacher)).length; i < DEMO_LIMITS.exams; i += 1) {
    const { id } = await teaching.addExam(teacher, exam);
    for (let again = 0; again < 10; again += 1) {
      await teaching.publish(teacher, id);
      if (again < 9) await teaching.unpublish(teacher, id);
    }
  }
  await visitors.clear();
}
const peak = await report('8 greedy visitors');
await db.close();
if (peak > MAX_MB) throw new Error(`The demo used ${Math.round(peak)} MB. The limit is ${MAX_MB} MB.`);
