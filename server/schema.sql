create table if not exists accounts (
  id uuid primary key,
  role text not null check (role in ('teacher', 'student')),
  name text not null,
  email text unique,
  password_hash text,
  demo_id uuid,
  created_at timestamptz not null default now()
);
create index if not exists accounts_demo on accounts (demo_id) where demo_id is not null;

create table if not exists sessions (
  token_hash text primary key,
  account_id uuid not null references accounts on delete cascade,
  expires_at timestamptz not null
);
create index if not exists sessions_account on sessions (account_id);

create table if not exists questions (
  id uuid primary key,
  teacher_id uuid not null references accounts on delete cascade,
  topic text not null,
  kind text not null check (kind in ('single', 'multi', 'number', 'short', 'written')),
  body jsonb not null,
  created_at timestamptz not null
);
create index if not exists questions_teacher on questions (teacher_id);

-- picks: the questions chosen for a draft. Publishing copies them into exam_questions,
-- so later edits to the question bank never change an exam that students have seen.
create table if not exists exams (
  id uuid primary key,
  teacher_id uuid not null references accounts on delete cascade,
  title text not null,
  instructions text not null default '',
  minutes int not null check (minutes > 0),
  opens_at timestamptz not null,
  closes_at timestamptz not null,
  picks jsonb not null default '[]',
  code text unique,
  published_at timestamptz,
  released_at timestamptz,
  created_at timestamptz not null,
  check (closes_at >= opens_at)
);
create index if not exists exams_teacher on exams (teacher_id);

create table if not exists exam_questions (
  id uuid primary key,
  exam_id uuid not null references exams on delete cascade,
  position int not null,
  kind text not null,
  topic text not null,
  body jsonb not null,
  marks double precision not null check (marks > 0),
  penalty double precision not null default 0 check (penalty >= 0),
  unique (exam_id, position)
);

create table if not exists attempts (
  id uuid primary key,
  exam_id uuid not null references exams on delete cascade,
  student_id uuid not null references accounts on delete cascade,
  layout jsonb not null, -- [{ "id": question, "options": [option ids] }] in this student's order
  started_at timestamptz not null,
  due_at timestamptz not null,
  submitted_at timestamptz,
  ended_by text check (ended_by in ('student', 'time')),
  unique (exam_id, student_id) -- one try each, whatever the number of tabs
);
create index if not exists attempts_student on attempts (student_id);
create index if not exists attempts_open on attempts (due_at) where submitted_at is null;

create table if not exists answers (
  attempt_id uuid not null references attempts on delete cascade,
  question_id uuid not null references exam_questions on delete cascade,
  response jsonb,
  marks double precision, -- null: not marked yet
  by_hand boolean not null default false,
  primary key (attempt_id, question_id)
);

create table if not exists absences (
  id bigint generated always as identity primary key,
  attempt_id uuid not null references attempts on delete cascade,
  left_at timestamptz not null,
  back_at timestamptz
);
create index if not exists absences_attempt on absences (attempt_id);
create unique index if not exists absences_one_open on absences (attempt_id) where back_at is null;
