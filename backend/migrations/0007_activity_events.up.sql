-- 0007 event storage columns on activity_logs and file_snapshots
-- (change group [F], FR-ED-01/04/07/08, NFR-REL-02).
-- Replaces flat-file logging with structured DB storage, UUID event deduplication,
-- and links monitoring events to student participations.

ALTER TABLE activity_logs
  ADD COLUMN event_id UUID UNIQUE,
  ADD COLUMN event_type TEXT,
  ADD COLUMN participation_id INTEGER REFERENCES lab_participations(participation_id),
  ADD COLUMN seq BIGINT,
  ADD COLUMN occurred_at TIMESTAMPTZ,
  ADD COLUMN received_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ADD COLUMN cwd TEXT,
  ADD COLUMN exit_code INTEGER,
  ADD COLUMN shell TEXT,
  ADD COLUMN history_id INTEGER,
  ADD COLUMN redacted BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN detail TEXT;

ALTER TABLE activity_logs
  ADD CONSTRAINT activity_logs_event_type_check
  CHECK (event_type IS NULL OR event_type IN ('command', 'command.executed', 'agent.started', 'agent.stopped', 'monitor.gap'));

ALTER TABLE file_snapshots
  ADD COLUMN event_id UUID UNIQUE,
  ADD COLUMN event_type TEXT,
  ADD COLUMN participation_id INTEGER REFERENCES lab_participations(participation_id),
  ADD COLUMN relative_path TEXT,
  ADD COLUMN size_bytes BIGINT,
  ADD COLUMN truncated BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN is_binary BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN seq BIGINT,
  ADD COLUMN occurred_at TIMESTAMPTZ,
  ADD COLUMN received_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP;

ALTER TABLE file_snapshots
  ADD CONSTRAINT file_snapshots_event_type_check
  CHECK (event_type IS NULL OR event_type IN ('baseline', 'created', 'modified', 'deleted', 'file.baseline', 'file.created', 'file.modified', 'file.deleted'));
