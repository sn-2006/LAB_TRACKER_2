-- 0011 Attendance percentage and late indicator (Phase 9B). Additive: existing frozen records keep their
-- status and policy_id; their new columns stay NULL ("not recorded by that policy").
ALTER TABLE attendance_records
  ADD COLUMN attendance_percent NUMERIC(5,2),
  ADD COLUMN late BOOLEAN;
ALTER TABLE attendance_records
  ADD CONSTRAINT attendance_records_percent_range CHECK (attendance_percent IS NULL OR (attendance_percent >= 0 AND attendance_percent <= 100));
