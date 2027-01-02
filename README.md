# Parcha

Timed online exams for a class. A teacher sets a paper and shares a code. Students write it in the browser, and it marks itself. Only written answers wait for a person.

*Parcha* is Hindi for an exam paper.

> **New project, 31 December 2026.** Built from scratch by Arpan Mukherjee, with AI help (Claude Code) for the code, tests and review. I worked on a college team project about online exams before this. No code from that project is used here.

![The start page: a 3D answer sheet that a ballpoint fills in, next to the words "Set the paper. Share a code. It marks itself."](docs/start.png)

The sheet on the start page is drawn with Three.js. Pick the answers on it, or let the pen do it, and an answer key comes down and marks them. It can be paused, and it stands still for people who ask their device for less motion.

![A student answering a question, with the time left and the answer sheet](docs/screenshot.png)

## Try it

**Live demo: https://parcha-demo.onrender.com** (free hosting, so the first visit can take about a minute to wake up)

Or on your own computer:

```
npm install
npm run build
npm run demo
```

Open http://localhost:3000. You get a private sample class with invented classmates. Take the open quiz as a student, then switch to the teacher and find your own paper there. No database is needed: the demo keeps everything in memory and deletes a class after an hour without use, or after ten minutes when every place is taken.

## What it does

**Teachers** keep a question bank, build exams from it, and set the opening time, closing time and minutes per student. They mark written answers without seeing names, see how each question went, send out the results, and download them as CSV.

**Students** enter the code and get their own order of questions and options. They can jump between questions and mark some for later. They see marks and right answers only after the teacher sends out the results.

| Question kind | How it is marked |
|---|---|
| One right option | Automatically |
| Several right options | Automatically, all or nothing |
| Number | Automatically, within the range the teacher allows |
| Short answer | Automatically, against a list of accepted answers |
| Written answer | By the teacher, next to a marking guide |

Any question that is marked automatically can take marks off for a wrong answer, if the teacher sets that. An empty answer never costs marks.

## The parts that have to be right

- **The server owns the clock.** Changing the time on a laptop does nothing. Saves are refused 5 seconds after the time is up, and papers are collected even if the browser is gone.
- **One try each.** The database allows one paper per student and exam. Starting in two tabs gives the same paper and the same clock.
- **No answer is lost at the end.** Saving and handing in lock the same row, so the last answer is either marked or refused, never dropped in silence. If the connection fails, the page says so and keeps trying.
- **The key stays on the server.** Papers are built field by field without it. Option ids are random, so they say nothing about the answer.
- **Published means fixed.** Publishing copies the questions. Later edits to the bank cannot change an exam students have seen.
- **A class can share one address.** Limits on requests count people, and limits on wrong passwords count per email, so 40 students behind one college network can all get in.

## What it does not do

- **It does not stop cheating.** It records when a student leaves the exam page and for how long. That can also be a notification or a crash, so treat it as a reason to ask and not as proof. It cannot see a second phone or another person in the room. There is no camera, on purpose.
- An answer typed while the connection is down is lost if the page is closed before it comes back. The page warns before closing.
- Someone who keeps typing wrong passwords for your email from your own network can hold up your sign-in for five minutes. Sign in before the exam starts. Those already signed in are not affected.
- No password reset and no email check. Anyone can sign up as a teacher, and sees only their own exams.
- It has been tested by automated tests and by hand, not with a real class.

## Run it with real accounts

You need Node 22 or newer and PostgreSQL. Copy `.env.example` to `.env`, set `DEMO_MODE=false` and your `DATABASE_URL`, then run `npm run build` and `npm start`. The tables are created at the first start.

## How it is built

React and Vite in front, Express 5 behind, PostgreSQL for storage. The demo and the quick tests run [PGlite](https://pglite.dev), which is PostgreSQL inside the Node process, so they use the same SQL as the real server.

```
server/core/questions.js  marking and what a student may see
server/core/papers.js     starting, saving, handing in, the clock
server/core/teaching.js   question bank, exams, results
server/schema.sql         tables and the rules the database enforces
web/src/Writing.jsx       the exam page: saving, timer, leaving the page
```

`npm test` runs the tests in memory. Set `TEST_DATABASE_URL` to run the exam rules on a PostgreSQL server too, as the GitHub checks do.

Fonts: [Anek Latin](https://fonts.google.com/specimen/Anek+Latin) and [Anek Devanagari](https://fonts.google.com/specimen/Anek+Devanagari), both under the Open Font License.
