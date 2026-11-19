-- 0006 active connection tracking columns and single open connection partial index
-- (change group [E], FR-PC-02/04/05/08/13, NFR-REL-08).
-- Connects individual agent logins to the parent participation and prevents multiple
-- simultaneous open sessions for a single student.

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM student_lab_sessions
    WHERE logout_time IS NULL
    GROUP BY usn HAVING count(*) > 1
  ) THEN
    RAISE EXCEPTION '0006 precondition failed: duplicate open student_lab_sessions exist for one or more students';
  END IF;
END $$;

ALTER TABLE student_lab_sessions
  ADD COLUMN participation_id INTEGER REFERENCES lab_participations(participation_id),
  ADD COLUMN last_seen_at TIMESTAMPTZ,
  ADD COLUMN close_reason TEXT,
  ADD COLUMN client_platform TEXT,
  ADD COLUMN client_host TEXT,
  ADD COLUMN agent_version TEXT;

ALTER TABLE student_lab_sessions
  ADD CONSTRAINT student_lab_sessions_close_reason_check
  CHECK (close_reason IS NULL OR close_reason IN ('STUDENT_EXIT', 'SUPERSEDED', 'HEARTBEAT_TIMEOUT', 'LAB_ENDED', 'TEACHER_ENDED'));

CREATE UNIQUE INDEX student_lab_sessions_one_open_per_student
  ON student_lab_sessions (usn)
  WHERE logout_time IS NULL;
