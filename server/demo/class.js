import { randomUUID } from 'node:crypto';
import { layoutOf, mark, toBody } from '../core/questions.js';

const options = (...texts) => texts.map((text) => ({ text: text.replace(/^\*/, ''), correct: text.startsWith('*') }));
const single = (topic, text, ...texts) => ({ kind: 'single', topic, text, options: options(...texts) });
const multi = (topic, text, ...texts) => ({ kind: 'multi', topic, text, options: options(...texts) });
const number = (topic, text, value, tolerance = 0) => ({ kind: 'number', topic, text, value, tolerance });
const short = (topic, text, ...accepted) => ({ kind: 'short', topic, text, accepted });
const written = (topic, text, guide) => ({ kind: 'written', topic, text, guide });

const NETWORKS = [
  single('Networks', 'Which device forwards packets between two different networks?', '*Router', 'Hub', 'Repeater', 'Network card'),
  single('Networks', 'Which port does HTTPS use by default?', '80', '*443', '22', '8080'),
  multi('Networks', 'Which of these are private IPv4 addresses? Choose all that apply.', '*10.0.0.5', '*192.168.1.20', '8.8.8.8', '*172.16.4.1'),
  number('Networks', 'How many usable host addresses does a /27 IPv4 network have?', 30),
  short('Networks', 'Which protocol turns a name like example.com into an IP address?', 'DNS', 'Domain Name System'),
  written('Networks', 'A video call must feel instant. Would you send it over TCP or UDP? Give two reasons.', 'UDP. One mark for each reason: no waiting for lost packets to be sent again, less overhead, a late frame is useless. TCP with a good argument can earn 1.'),
];
const QUIZ = [
  single('Computer basics', 'What does the operating system do when a program needs more memory than is free?', '*Moves pages that are not in use to disk', 'Deletes the oldest files', 'Slows down the clock', 'Restarts the program'),
  multi('Computer basics', 'Which of these lose their contents when the power goes off? Choose all that apply.', '*RAM', '*CPU cache', 'SSD', 'ROM'),
  number('Computer basics', 'Write the binary number 101101 in decimal.', 45),
  short('Computer basics', 'What is the smallest addressable unit of memory called on most computers?', 'byte', 'a byte', '1 byte'),
  single('Algorithms', 'A sorted list has 1,000 items. About how many steps does binary search need at most?', '*10', '100', '500', '1,000'),
  number('Computer basics', 'A file is 3 MB and the connection carries 8 megabits per second. How many seconds does the download take, if nothing slows it down?', 3, 0.1),
];
const SQL = [
  single('Databases', 'Which clause filters groups after GROUP BY?', 'WHERE', '*HAVING', 'ORDER BY', 'LIMIT'),
  short('Databases', 'Which word removes duplicate rows from a SELECT result?', 'DISTINCT'),
  multi('Databases', 'Which statements change stored data? Choose all that apply.', '*UPDATE', '*DELETE', 'SELECT', '*INSERT'),
  number('Databases', 'Table A has 4 rows and table B has 5. How many rows does A CROSS JOIN B return?', 20),
];
const SPARE = [
  written('Databases', 'Explain what a foreign key protects you from, with an example.', 'Rows that point at something that does not exist, 1 mark. A fitting example, 1 mark.'),
  single('Algorithms', 'Which of these sorts is stable?', '*Merge sort', 'Heap sort', 'Selection sort with swaps', 'Quicksort with swaps'),
];

const CLASSMATES = ['Aarav Menon', 'Diya Kapoor', 'Farhan Ali', 'Gurpreet Singh', 'Ishita Das', 'Kabir Joshi', 'Lakshmi Iyer', 'Meera Pillai', 'Nikhil Rao', 'Pooja Shetty', 'Rohan Bose', 'Sana Sheikh'];
const ESSAYS = [
  ['UDP. A lost packet is not sent again, so the picture does not freeze while waiting. It also has a smaller header and no handshake.', 2],
  ['UDP because it is faster.', 0.5],
  ['I would use UDP. An old video frame is useless, so sending it again only wastes time, and UDP has less overhead.', 2],
  ['TCP because every packet arrives and in the right order, and we do not want to lose any part of the video.', 1],
  ['UDP: no waiting for acknowledgements, and dropped frames are hardly visible.', null],
  ['UDP is better, since TCP slows down when packets are lost, and in a call delay is worse than a small glitch.', null],
  ['Both can work but UDP is used by most video call apps.', null],
];

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const pick = (list) => list[Math.floor(Math.random() * list.length)];

/** What a simulated student answers: right with the given chance. */
function answerTo({ kind, body }, skill, index) {
  if (Math.random() > 0.96) return null;
  const right = Math.random() < skill;
  if (kind === 'written') return ESSAYS[index % ESSAYS.length][0];
  if (kind === 'number') return String(right ? body.value : body.value + pick([-2, 1, 2, 10]));
  if (kind === 'short') return right ? pick(body.accepted) : pick(['IP', 'bit', 'UNIQUE', 'DHCP']);
  if (right) return body.correct;
  const wrong = body.options.map((option) => option.id).filter((id) => !body.correct.includes(id));
  return kind === 'multi' ? body.correct.slice(1) : [pick(wrong)];
}

/**
 * One teacher, one student for the visitor to play, twelve invented classmates and four exams:
 * one to mark, one open now, one with results out and one draft.
 */
export async function createClass(db, demoId) {
  const now = Date.now();
  const at = (ms) => new Date(now + ms).toISOString();
  const person = (role, name) => ({ id: randomUUID(), role, name, email: null, password_hash: null, demo_id: demoId, created_at: at(0) });
  const teacher = person('teacher', 'Ms. Fernandes');
  const visitor = person('student', 'You');
  const mates = CLASSMATES.map((name) => person('student', name));

  const bank = (list, age) => list.map((question, i) => ({ id: randomUUID(), teacher_id: teacher.id, topic: question.topic, kind: question.kind, body: toBody(question), created_at: at(-age - i * 1000) }));
  const networks = bank(NETWORKS, 3 * DAY);
  const quiz = bank(QUIZ, 2 * DAY);
  const sql = bank(SQL, 9 * DAY);
  const spare = bank(SPARE, DAY);

  const rows = { accounts: [teacher, visitor, ...mates], questions: [...networks, ...quiz, ...sql, ...spare], exams: [], exam_questions: [], attempts: [], answers: [] };
  const absences = [];

  function exam({ title, instructions = '', minutes, opens, closes, questions, penalty = 0, released = null, draft = false, age }) {
    const id = randomUUID();
    const picks = questions.map((q) => ({ questionId: q.id, marks: q.kind === 'written' ? 2 : 1, penalty: q.kind === 'single' ? penalty : 0 }));
    const code = draft ? null : Array.from({ length: 8 }, () => pick([...'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'])).join('');
    rows.exams.push({
      id, teacher_id: teacher.id, title, instructions, minutes, opens_at: at(opens), closes_at: at(closes), picks, code,
      published_at: draft ? null : at(opens - DAY), released_at: released === null ? null : at(released), created_at: at(-age),
    });
    const copies = draft ? [] : questions.map(({ topic, kind, body }, position) => ({ id: randomUUID(), exam_id: id, position, kind, topic, body, marks: picks[position].marks, penalty: picks[position].penalty }));
    rows.exam_questions.push(...copies);
    return { id, code, minutes, copies, opens };
  }

  function sit(theExam, student, { started, took, writing = false, skill, index = 0 }) {
    const id = randomUUID();
    const late = took >= theExam.minutes;
    const answered = writing ? theExam.copies.slice(0, 3) : theExam.copies;
    rows.attempts.push({
      id, exam_id: theExam.id, student_id: student.id, layout: layoutOf(theExam.copies), started_at: at(started), due_at: at(started + theExam.minutes * MINUTE),
      submitted_at: writing ? null : at(started + took * MINUTE), ended_by: writing ? null : late ? 'time' : 'student',
    });
    for (const question of answered) {
      const response = answerTo(question, skill, index);
      const given = question.kind === 'written' && response ? ESSAYS[index % ESSAYS.length][1] : mark(question, response);
      rows.answers.push({ attempt_id: id, question_id: question.id, response, marks: writing ? null : given, by_hand: question.kind === 'written' && given !== null });
    }
    if (index % 4 === 1 && took > 3) absences.push([id, at(started + 2 * MINUTE), at(started + 2 * MINUTE + (20 + index * 9) * 1000)]);
  }

  const past = exam({ title: 'SQL warm-up', minutes: 10, opens: -8 * DAY, closes: -7 * DAY, questions: sql, released: -7 * DAY + 60 * MINUTE, age: 9 * DAY });
  const toMark = exam({ title: 'Networks: unit test', minutes: 30, opens: -DAY - 120 * MINUTE, closes: -DAY, questions: networks, penalty: 0.25, age: 3 * DAY });
  const open = exam({ title: 'Computer basics: quick quiz', instructions: 'Rough work on paper is fine. A calculator is not.', minutes: 10, opens: -30 * MINUTE, closes: 180 * MINUTE, questions: quiz, penalty: 0.25, age: 2 * DAY });
  exam({ title: 'Databases: mid-term', minutes: 45, opens: 7 * DAY, closes: 7 * DAY + 120 * MINUTE, questions: [...sql.slice(0, 2), spare[0]], draft: true, age: DAY });

  sit(past, visitor, { started: past.opens + 5 * MINUTE, took: 7, skill: 0.7 });
  mates.forEach((mate, index) => {
    const skill = 0.45 + (index % 5) * 0.11;
    sit(past, mate, { started: past.opens + index * MINUTE, took: 4 + (index % 6), skill, index });
    sit(toMark, mate, { started: toMark.opens + index * MINUTE, took: index === 5 ? 30 : 14 + index, skill, index });
    if (index < 5) sit(open, mate, { started: -(9 - index) * MINUTE, took: 5, writing: index > 2, skill, index });
  });

  await db.tx(async (query) => {
    for (const [table, list] of Object.entries(rows)) {
      await query(`insert into ${table} select * from jsonb_populate_recordset(null::${table}, $1::jsonb)`, [JSON.stringify(list)]);
    }
    await query(
      'insert into absences (attempt_id, left_at, back_at) select (a->>0)::uuid, (a->>1)::timestamptz, (a->>2)::timestamptz from jsonb_array_elements($1::jsonb) a',
      [JSON.stringify(absences)],
    );
  });
  return { teacher: teacher.id, student: visitor.id, code: open.code };
}
