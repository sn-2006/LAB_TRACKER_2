-- migrate:irreversible
-- 0000 baseline (change group [A]): the schema of the LIVE database as verified read-only on
-- 2026-11-18 (docs/implementation/schema-comparison.md). It differs from db/schema.sql only in
-- `teachers`: live has no UNIQUE on login_id/email and no NOT NULL on teacher_code, login_id,
-- password, name. Those are corrected by 0001.
--   Fresh database:    `migrate up` executes this file.
--   Existing database: `migrate baseline` compares the live catalogue with
--                      0000_baseline.fingerprint.json and only RECORDS this version (no DDL runs).

CREATE TABLE students (
    usn TEXT PRIMARY KEY,
    name TEXT,
    login_id TEXT UNIQUE,
    clg_email TEXT
);

CREATE TABLE teachers (
    teacher_id SERIAL PRIMARY KEY,
    teacher_code TEXT UNIQUE,
    login_id TEXT,
    password TEXT,
    name TEXT,
    email TEXT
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
