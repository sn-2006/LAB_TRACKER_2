-- Reverts 0011 (the stored percentages and late flags are lost; statuses stay).
ALTER TABLE attendance_records DROP CONSTRAINT IF EXISTS attendance_records_percent_range;
ALTER TABLE attendance_records DROP COLUMN IF EXISTS late, DROP COLUMN IF EXISTS attendance_percent;
