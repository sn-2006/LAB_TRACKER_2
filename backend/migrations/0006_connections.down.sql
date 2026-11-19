-- Reverts 0006 connection tracking columns and single open connection index.
DROP INDEX IF EXISTS student_lab_sessions_one_open_per_student;
ALTER TABLE student_lab_sessions DROP CONSTRAINT IF EXISTS student_lab_sessions_close_reason_check;
ALTER TABLE student_lab_sessions
  DROP COLUMN IF EXISTS agent_version,
  DROP COLUMN IF EXISTS client_host,
  DROP COLUMN IF EXISTS client_platform,
  DROP COLUMN IF EXISTS close_reason,
  DROP COLUMN IF EXISTS last_seen_at,
  DROP COLUMN IF EXISTS participation_id;
