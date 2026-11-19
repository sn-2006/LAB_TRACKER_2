-- 0009 performance and foreign-key indexes (change group [H], NFR-PERF-03/05).
-- Adds indexes on foreign keys, time ranges and event timelines.

CREATE INDEX idx_als_time_window ON active_lab_sessions (start_time, end_time);
CREATE INDEX idx_als_created_by ON active_lab_sessions (created_by);
CREATE INDEX idx_als_lab_id ON active_lab_sessions (lab_id);

CREATE INDEX idx_lp_lab_session_id ON lab_participations (lab_session_id);
CREATE INDEX idx_lp_usn ON lab_participations (usn);

CREATE INDEX idx_sls_usn ON student_lab_sessions (usn);
CREATE INDEX idx_sls_participation_id ON student_lab_sessions (participation_id);
CREATE INDEX idx_sls_lab_id ON student_lab_sessions (lab_id);

CREATE INDEX idx_al_participation_occurred ON activity_logs (participation_id, occurred_at);
CREATE INDEX idx_al_student_lab_id ON activity_logs (student_lab_id);

CREATE INDEX idx_fs_participation_occurred ON file_snapshots (participation_id, occurred_at);
CREATE INDEX idx_fs_student_lab_id ON file_snapshots (student_lab_id);

CREATE INDEX idx_ar_usn ON attendance_records (usn);
