-- LAB_TRACKER2 example seed data — FICTIONAL, for development and demos only.
-- Contains no real people, no real USNs (college code "1XX" does not exist) and no usable password.
--
-- Schema first (Phase 4: migrations, not db/schema.sql), from backend/:
--   npm run migrate -- up --to 0003 --database <db> --yes [--backup-verified]
-- then this file:  psql -d <db> -f db/seeds/dev_seed.example.sql
--
-- The demo teacher has no plaintext password. password_hash below is a bcrypt hash of a RANDOM value
-- that nobody knows, so the account cannot be used until you set a password (from backend/):
--   npm run set-password -- --role teacher --login-id teacher.demo --database <db> --yes [--backup-verified]
-- Students get passwords the same way (--role student); student login arrives in Phase 6.

INSERT INTO teachers (teacher_code, login_id, password_hash, name, email)
VALUES ('T900', 'teacher.demo', '$2b$10$GDo4qCCNpCFgvnijibnYw.VVck45r0lWitBmTA.oiYaXi5UwMD4km', 'Demo Teacher', 'teacher.demo@example.invalid');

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
