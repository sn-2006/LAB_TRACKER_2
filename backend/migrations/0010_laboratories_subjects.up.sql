-- 0010 Laboratories, subjects and subject enrolment (Phase 9A). Additive: no row is changed or removed.
-- The baseline table lab_sessions already is the laboratory definition (lab_id, lab_name, is_active) and
-- every occurrence references it (active_lab_sessions.lab_id), so it is reused as the laboratory table.
-- Its legacy columns teacher_id / start_time / end_time / is_active stay untouched: is_active is still toggled
-- by the undocumented legacy endpoints /api/lab/start|stop (OD-07), so availability gets its own column.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM lab_sessions WHERE lab_name IS NOT NULL GROUP BY lower(lab_name) HAVING count(*) > 1) THEN
    RAISE EXCEPTION '0010 precondition failed: duplicate laboratory names in lab_sessions';
  END IF;
END $$;

ALTER TABLE lab_sessions
  ADD COLUMN department TEXT,
  ADD COLUMN location TEXT,
  ADD COLUMN in_service BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE lab_sessions
  ADD CONSTRAINT lab_sessions_text_lengths CHECK (
    (lab_name IS NULL OR char_length(lab_name) BETWEEN 1 AND 100)
    AND (department IS NULL OR char_length(department) <= 100)
    AND (location IS NULL OR char_length(location) <= 100)) NOT VALID;
CREATE UNIQUE INDEX lab_sessions_lab_name_key ON lab_sessions (lower(lab_name));

CREATE TABLE subjects (
    subject_id SERIAL PRIMARY KEY,
    subject_code TEXT NOT NULL,
    subject_name TEXT NOT NULL,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT subjects_code_format CHECK (subject_code ~ '^[A-Za-z0-9][A-Za-z0-9 _.-]{0,19}$'),
    CONSTRAINT subjects_name_length CHECK (char_length(subject_name) BETWEEN 1 AND 100)
);
CREATE UNIQUE INDEX subjects_subject_code_key ON subjects (upper(subject_code));

-- Expected cohort of a subject (attendance roster). A subject without enrolments falls back to all
-- active students (Phase 8 behaviour).
CREATE TABLE subject_enrollments (
    subject_id INTEGER NOT NULL REFERENCES subjects(subject_id) ON DELETE CASCADE,
    usn TEXT NOT NULL REFERENCES students(usn),
    enrolled_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT subject_enrollments_pkey PRIMARY KEY (subject_id, usn)
);
CREATE INDEX subject_enrollments_usn_idx ON subject_enrollments (usn);

-- Occurrences created before Phase 9 keep subject_id NULL; the service requires it for new ones.
ALTER TABLE active_lab_sessions ADD COLUMN subject_id INTEGER REFERENCES subjects(subject_id);
CREATE INDEX active_lab_sessions_subject_idx ON active_lab_sessions (subject_id);
CREATE INDEX active_lab_sessions_lab_time_idx ON active_lab_sessions (lab_id, start_time);
