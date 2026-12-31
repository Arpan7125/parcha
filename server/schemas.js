import { z } from 'zod';
import { storable, tidy } from './core/questions.js';

const text = (min, max) => z.string().transform(storable).pipe(z.string().trim().min(min, min === 1 ? 'Fill this in.' : `Use at least ${min} characters.`).max(max, `Use at most ${max} characters.`));
const email = z.string().trim().toLowerCase().max(200).pipe(z.email('Enter a full email address.'));
const quarters = (min, max) => z.number().min(min).max(max).multipleOf(0.25, 'Use steps of 0.25.');
const when = z.iso.datetime({ message: 'Choose a date and time.' }).transform((value) => new Date(value));

export const id = z.uuid();
export const demo = z.strictObject({});
export const signIn = z.strictObject({ email, password: z.string().min(1).max(200) });
export const register = z.strictObject({
  role: z.enum(['teacher', 'student']), name: text(2, 60), email, password: z.string().min(10, 'Use at least 10 characters.').max(200),
});

const base = { topic: text(1, 60), text: text(1, 2000) };
const different = (list) => new Set(list.map(tidy)).size === list.length;
const options = z.array(z.strictObject({ text: text(1, 300), correct: z.boolean() })).min(2, 'Give at least 2 options.').max(6)
  .refine((list) => new Set(list.map((option) => option.text)).size === list.length, 'Two options are the same.');
const correct = (list) => list.filter((option) => option.correct).length;
export const question = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('single'), ...base, options: options.refine((list) => correct(list) === 1, 'Mark exactly one option as right.') }),
  z.strictObject({ kind: z.literal('multi'), ...base, options: options.refine((list) => correct(list) >= 1, 'Mark at least one option as right.') }),
  z.strictObject({ kind: z.literal('number'), ...base, value: z.number('Enter the right number.'), tolerance: z.number('Enter how far off is allowed.').min(0) }),
  z.strictObject({ kind: z.literal('short'), ...base, accepted: z.array(text(1, 200)).min(1, 'Give at least one accepted answer.').max(10).refine(different, 'Two accepted answers are the same.') }),
  z.strictObject({ kind: z.literal('written'), ...base, guide: text(0, 2000) }),
]);

export const exam = z.strictObject({
  title: text(1, 120),
  instructions: text(0, 2000),
  minutes: z.number('Enter the minutes.').int('Use whole minutes.').min(1).max(600),
  opensAt: when,
  closesAt: when,
  picks: z.array(z.strictObject({ questionId: id, marks: quarters(0.25, 100), penalty: quarters(0, 100) })
    .refine((pick) => pick.penalty <= pick.marks, 'A wrong answer cannot cost more than the question is worth.'))
    .max(100).refine((list) => new Set(list.map((pick) => pick.questionId)).size === list.length, 'A question is in the exam twice.'),
}).refine((value) => value.closesAt > value.opensAt, { message: 'The exam must close after it opens.', path: ['closesAt'] });

export const code = z.strictObject({ code: z.string().transform((value) => value.toUpperCase().replace(/[^A-Z0-9]/g, '')).pipe(z.string().length(8, 'A code has 8 letters and numbers.')) });
export const answer = z.strictObject({ response: z.union([z.null(), z.string().max(10_000), z.array(z.string().max(40)).max(6)]) });
export const away = z.strictObject({ away: z.boolean() });
export const marks = z.strictObject({ marks: quarters(-100, 100) });
