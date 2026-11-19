-- 0008 attendance_records table (change group [G], FR-AT-05).
-- Stores final attendance records computed and frozen at the end of each lab occurrence.

CREATE TABLE attendance_records (
    lab_session_id INTEGER NOT NULL REFERENCES active_lab_sessions(lab_session_id),
    usn TEXT NOT NULL REFERENCES students(usn),
    status TEXT NOT NULL,
    connected_seconds INTEGER NOT NULL,
    first_joined_at TIMESTAMPTZ,
    last_seen_at TIMESTAMPTZ,
    connection_count INTEGER NOT NULL DEFAULT 0,
    policy_id TEXT NOT NULL,
    computed_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT attendance_records_pkey PRIMARY KEY (lab_session_id, usn),
    CONSTRAINT attendance_records_status_check
      CHECK (lower(status) IN ('present', 'late', 'partial', 'absent')),
    CONSTRAINT attendance_records_connected_seconds_check
      CHECK (connected_seconds >= 0),
    CONSTRAINT attendance_records_connection_count_check
      CHECK (connection_count >= 0),
    CONSTRAINT attendance_records_time_order
      CHECK (last_seen_at IS NULL OR first_joined_at IS NULL OR last_seen_at >= first_joined_at)
);
