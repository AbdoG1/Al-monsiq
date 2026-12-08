CREATE TABLE IF NOT EXISTS students (
  id SERIAL PRIMARY KEY,
  student_no TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  year INT DEFAULT 1,
  current_subject TEXT,
  fcm_token TEXT,
  is_admin BOOLEAN DEFAULT false,
  created_at TIMESTAMPTZ DEFAULT now()
);
CREATE TABLE IF NOT EXISTS results (
  id SERIAL PRIMARY KEY,
  student_no TEXT NOT NULL,
  subject TEXT NOT NULL,
  grade NUMERIC NOT NULL,
  max_grade NUMERIC NOT NULL DEFAULT 100,
  term TEXT NOT NULL DEFAULT 'الفصل الأول',
  published_at TIMESTAMPTZ DEFAULT now(),
  UNIQUE (student_no, subject, term)
);
CREATE TABLE IF NOT EXISTS schedule (
  id SERIAL PRIMARY KEY,
  year INT NOT NULL,
  day TEXT NOT NULL,
  start_time TEXT NOT NULL,
  end_time TEXT,
  subject TEXT NOT NULL,
  place TEXT
);
CREATE TABLE IF NOT EXISTS motivations (
  id SERIAL PRIMARY KEY,
  subject TEXT,           -- NULL = رسالة عامة
  text TEXT NOT NULL
);
-- لجعل حساب مشرفاً:
-- UPDATE students SET is_admin = true WHERE student_no = 'رقمك';

-- مزايا الطالب (v2): عدد الساعات المعتمدة + مهام وملاحظات وامتحانات وحضور
ALTER TABLE results ADD COLUMN IF NOT EXISTS credits NUMERIC NOT NULL DEFAULT 1;
CREATE TABLE IF NOT EXISTS items (
  id SERIAL PRIMARY KEY,
  student_id INT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,            -- task | note | exam | attendance
  data JSONB NOT NULL DEFAULT '{}',
  created_at TIMESTAMPTZ DEFAULT now()
);
CREATE INDEX IF NOT EXISTS items_student_kind ON items(student_id, kind);
