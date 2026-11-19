-- 0005 lab_participations table (change group [D], FR-PC-01/03, FR-AT-01).
-- One record per student per lab occurrence, anchoring attendance and multiple connection attempts.

CREATE TABLE lab_participations (
    participation_id SERIAL PRIMARY KEY,
    lab_session_id INTEGER NOT NULL REFERENCES active_lab_sessions(lab_session_id),
    usn TEXT NOT NULL REFERENCES students(usn),
    first_joined_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    last_seen_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    closed_at TIMESTAMPTZ,
    CONSTRAINT lab_participations_session_usn_key UNIQUE (lab_session_id, usn),
    CONSTRAINT lab_participations_time_order CHECK (last_seen_at >= first_joined_at),
    CONSTRAINT lab_participations_closed_after_joined CHECK (closed_at IS NULL OR closed_at >= first_joined_at)
);
