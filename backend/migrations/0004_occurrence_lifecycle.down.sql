-- Reverts 0004 occurrence lifecycle columns and interval constraint.
ALTER TABLE active_lab_sessions DROP CONSTRAINT IF EXISTS active_lab_sessions_valid_interval;
ALTER TABLE active_lab_sessions
  DROP COLUMN IF EXISTS attendance_finalized_at,
  DROP COLUMN IF EXISTS ended_at,
  DROP COLUMN IF EXISTS cancelled_at,
  DROP COLUMN IF EXISTS created_by;
