-- Reverts 0010. Removes subjects, enrolments and the session subject link (Phase 9 data in them is lost;
-- take a backup first). Laboratory rows and their lab_name stay.
DROP INDEX IF EXISTS active_lab_sessions_lab_time_idx;
DROP INDEX IF EXISTS active_lab_sessions_subject_idx;
ALTER TABLE active_lab_sessions DROP COLUMN IF EXISTS subject_id;
DROP TABLE IF EXISTS subject_enrollments;
DROP TABLE IF EXISTS subjects;
DROP INDEX IF EXISTS lab_sessions_lab_name_key;
ALTER TABLE lab_sessions DROP CONSTRAINT IF EXISTS lab_sessions_text_lengths;
ALTER TABLE lab_sessions DROP COLUMN IF EXISTS in_service, DROP COLUMN IF EXISTS location, DROP COLUMN IF EXISTS department;
