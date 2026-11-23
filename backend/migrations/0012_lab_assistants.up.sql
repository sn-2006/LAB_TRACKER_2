-- 0012 Lab Assistant accounts (Phase 9C). Additive: a new table only.
-- Assignment rules: every assistant belongs to exactly one laboratory (lab_id NOT NULL) and a laboratory
-- has at most one ACTIVE assistant (partial unique index). Deactivating an assistant frees the laboratory
-- for a replacement without deleting history. Passwords: bcrypt hashes only (set with scripts/set-password).
CREATE TABLE lab_assistants (
    assistant_id SERIAL PRIMARY KEY,
    login_id TEXT NOT NULL,
    name TEXT NOT NULL,
    email TEXT,
    password_hash TEXT,
    lab_id INTEGER NOT NULL REFERENCES lab_sessions(lab_id),
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT lab_assistants_login_id_format CHECK (login_id ~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$'),
    CONSTRAINT lab_assistants_name_length CHECK (char_length(name) BETWEEN 1 AND 100),
    CONSTRAINT lab_assistants_password_hash_format
      CHECK (password_hash IS NULL OR password_hash ~ '^\$2[aby]\$[0-9]{2}\$[./A-Za-z0-9]{53}$')
);
CREATE UNIQUE INDEX lab_assistants_login_id_key ON lab_assistants (lower(login_id));
CREATE UNIQUE INDEX lab_assistants_email_key ON lab_assistants (lower(email)) WHERE email IS NOT NULL;
CREATE UNIQUE INDEX lab_assistants_one_active_per_lab ON lab_assistants (lab_id) WHERE is_active;
