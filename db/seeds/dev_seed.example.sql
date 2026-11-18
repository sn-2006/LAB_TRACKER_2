-- LAB_TRACKER2 example seed data — FICTIONAL, for development and demos only.
-- Contains no real people, no real USNs (college code "1XX" does not exist) and no real password.
--
-- The teacher password below is a PLACEHOLDER. Change it before use:
--   UPDATE teachers SET password = '<your password>' WHERE login_id = 'teacher.demo';
-- (Phase 4 replaces plaintext passwords with bcrypt hashes; see docs/requirements FR-TA-02.)
--
-- Usage (after db/schema.sql):  psql -d lab_tracker -f db/seeds/dev_seed.example.sql

INSERT INTO teachers (teacher_code, login_id, password, name, email)
VALUES ('T900', 'teacher.demo', 'CHANGE_ME_BEFORE_USE', 'Demo Teacher', 'teacher.demo@example.invalid');

INSERT INTO lab_sessions (lab_name, teacher_id, start_time, end_time)
VALUES ('Demo OS Lab', 1, CURRENT_TIMESTAMP - INTERVAL '1 hour', CURRENT_TIMESTAMP + INTERVAL '2 hours');

-- login_id must match the student's OS username on their laptop (current launcher uses `whoami`).
INSERT INTO students (usn, name, login_id, clg_email) VALUES
  ('1XX24CS901', 'Demo Student One',   'demo_student1', 'demo1@example.invalid'),
  ('1XX24CS902', 'Demo Student Two',   'demo_student2', 'demo2@example.invalid'),
  ('1XX24CS903', 'Demo Student Three', 'demo_student3', 'demo3@example.invalid');

-- An active lab occurrence (started 10 minutes ago, 60 minutes long) so the student flow can be tried immediately.
INSERT INTO active_lab_sessions (lab_id, start_time, end_time, is_active)
VALUES (1, CURRENT_TIMESTAMP - INTERVAL '10 minutes', CURRENT_TIMESTAMP + INTERVAL '50 minutes', TRUE);
