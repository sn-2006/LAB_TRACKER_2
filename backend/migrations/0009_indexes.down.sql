-- Reverts 0009 performance and FK indexes.
DROP INDEX IF EXISTS idx_ar_usn;
DROP INDEX IF EXISTS idx_fs_student_lab_id;
DROP INDEX IF EXISTS idx_fs_participation_occurred;
DROP INDEX IF EXISTS idx_al_student_lab_id;
DROP INDEX IF EXISTS idx_al_participation_occurred;
DROP INDEX IF EXISTS idx_sls_lab_id;
DROP INDEX IF EXISTS idx_sls_participation_id;
DROP INDEX IF EXISTS idx_sls_usn;
DROP INDEX IF EXISTS idx_lp_usn;
DROP INDEX IF EXISTS idx_lp_lab_session_id;
DROP INDEX IF EXISTS idx_als_lab_id;
DROP INDEX IF EXISTS idx_als_created_by;
DROP INDEX IF EXISTS idx_als_time_window;
