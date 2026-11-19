-- Reverts 0007 event storage columns and event_id uniqueness.
ALTER TABLE file_snapshots
  DROP CONSTRAINT IF EXISTS file_snapshots_event_type_check,
  DROP CONSTRAINT IF EXISTS file_snapshots_event_id_key,
  DROP COLUMN IF EXISTS received_at,
  DROP COLUMN IF EXISTS occurred_at,
  DROP COLUMN IF EXISTS seq,
  DROP COLUMN IF EXISTS is_binary,
  DROP COLUMN IF EXISTS truncated,
  DROP COLUMN IF EXISTS size_bytes,
  DROP COLUMN IF EXISTS relative_path,
  DROP COLUMN IF EXISTS participation_id,
  DROP COLUMN IF EXISTS event_type,
  DROP COLUMN IF EXISTS event_id;

ALTER TABLE activity_logs
  DROP CONSTRAINT IF EXISTS activity_logs_event_type_check,
  DROP CONSTRAINT IF EXISTS activity_logs_event_id_key,
  DROP COLUMN IF EXISTS detail,
  DROP COLUMN IF EXISTS redacted,
  DROP COLUMN IF EXISTS history_id,
  DROP COLUMN IF EXISTS shell,
  DROP COLUMN IF EXISTS exit_code,
  DROP COLUMN IF EXISTS cwd,
  DROP COLUMN IF EXISTS received_at,
  DROP COLUMN IF EXISTS occurred_at,
  DROP COLUMN IF EXISTS seq,
  DROP COLUMN IF EXISTS participation_id,
  DROP COLUMN IF EXISTS event_type,
  DROP COLUMN IF EXISTS event_id;
