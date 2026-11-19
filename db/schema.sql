-- SUPERSEDED (Phase 4): the schema is now managed by versioned migrations in backend/migrations/
-- (`npm run migrate`, see docs/operations/migration-runbook.md). This file is kept for reference
-- only; it is the intended pre-Phase-4 DDL and differs from the live baseline in `teachers`
-- (see backend/migrations/0000_baseline.up.sql). Do not use it to create new databases.
--
-- LAB_TRACKER2 database schema (DDL only).
-- Seed data was moved out of this file in Phase 3 (docs/implementation/phase-3-preparation-report.md §4):
--   db/seeds/dev_seed.example.sql  fictional demo data (versioned)
--   db/seeds/dev_seed.local.sql    your original local seed (NOT versioned, ignored by Git)
-- Usage: psql -d lab_tracker -f db/schema.sql && psql -d lab_tracker -f db/seeds/<seed file>

CREATE TABLE students (
    usn TEXT PRIMARY KEY,
    name TEXT,
    login_id TEXT UNIQUE,
    clg_email TEXT
);

CREATE TABLE teachers (
    teacher_id SERIAL PRIMARY KEY,
    teacher_code TEXT UNIQUE NOT NULL,
    login_id TEXT UNIQUE NOT NULL,
    password TEXT NOT NULL,
    name TEXT NOT NULL,
    email TEXT UNIQUE
);

CREATE TABLE lab_sessions (
    lab_id SERIAL PRIMARY KEY,
    lab_name TEXT,
    teacher_id INTEGER REFERENCES teachers(teacher_id),
    start_time TIMESTAMP,
    end_time TIMESTAMP,
    is_active BOOLEAN DEFAULT TRUE
);

CREATE TABLE active_lab_sessions (
    lab_session_id SERIAL PRIMARY KEY,
    lab_id INTEGER REFERENCES lab_sessions(lab_id),
    start_time TIMESTAMP,
    end_time TIMESTAMP,
    is_active BOOLEAN DEFAULT TRUE
);

CREATE TABLE student_lab_sessions (
    student_lab_id SERIAL PRIMARY KEY,
    usn TEXT REFERENCES students(usn),
    lab_id INTEGER REFERENCES lab_sessions(lab_id),
    login_time TIMESTAMP,
    logout_time TIMESTAMP,
    session_log_file_path TEXT
);

CREATE TABLE activity_logs (
    activity_id SERIAL PRIMARY KEY,
    student_lab_id INTEGER REFERENCES student_lab_sessions(student_lab_id),
    command TEXT,
    output TEXT,
    timestamp TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE file_snapshots (
    file_id SERIAL PRIMARY KEY,
    student_lab_id INTEGER REFERENCES student_lab_sessions(student_lab_id),
    file_name TEXT,
    content TEXT,
    hash TEXT,
    timestamp TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE time_adjustments (
    adjustment_id SERIAL PRIMARY KEY,
    usn TEXT REFERENCES students(usn),
    lab_id INTEGER REFERENCES lab_sessions(lab_id),
    new_start_time TIMESTAMP,
    new_end_time TIMESTAMP,
    reason TEXT
);

