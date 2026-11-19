-- 0004 occurrence lifecycle and interval validity (change group [C], FR-LM-06/07/08, FR-AT-05).
-- Adds created_by (FK teachers), cancelled_at, ended_at, attendance_finalized_at,
-- and validates CHECK (end_time > start_time).

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM active_lab_sessions WHERE end_time <= start_time) THEN
    RAISE EXCEPTION '0004 precondition failed: active_lab_sessions contains rows where end_time <= start_time';
  END IF;
END $$;

ALTER TABLE active_lab_sessions
  ADD COLUMN created_by INTEGER REFERENCES teachers(teacher_id),
  ADD COLUMN cancelled_at TIMESTAMPTZ,
  ADD COLUMN ended_at TIMESTAMPTZ,
  ADD COLUMN attendance_finalized_at TIMESTAMPTZ;

ALTER TABLE active_lab_sessions
  ADD CONSTRAINT active_lab_sessions_valid_interval
  CHECK (end_time > start_time) NOT VALID;

ALTER TABLE active_lab_sessions
  VALIDATE CONSTRAINT active_lab_sessions_valid_interval;
