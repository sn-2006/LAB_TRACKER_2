-- 0002 credentials (change group [B], SEC-02, FR-TA-02, FR-SA-04). Additive only.
--   teachers.password_hash  bcrypt hash; filled by scripts/hash-teacher-passwords.js
--   students.password_hash  bcrypt hash; set by scripts/set-password.js (student login: Phase 6)
--   students.is_active      deactivated students cannot log in (Phase 6)
-- The plaintext column teachers.password is kept until the hashes are verified (expand/contract);
-- 0003 forbids it afterwards. Existing code that reads teachers.password keeps working.

ALTER TABLE teachers ADD COLUMN password_hash TEXT;
ALTER TABLE teachers ADD CONSTRAINT teachers_password_hash_format
  CHECK (password_hash IS NULL OR password_hash ~ '^\$2[aby]\$[0-9]{2}\$[./A-Za-z0-9]{53}$');
-- A teacher always has some credential (plaintext until migrated, or a hash).
ALTER TABLE teachers ADD CONSTRAINT teachers_has_credential
  CHECK (password IS NOT NULL OR password_hash IS NOT NULL);

ALTER TABLE students ADD COLUMN password_hash TEXT;
ALTER TABLE students ADD CONSTRAINT students_password_hash_format
  CHECK (password_hash IS NULL OR password_hash ~ '^\$2[aby]\$[0-9]{2}\$[./A-Za-z0-9]{53}$');
ALTER TABLE students ADD COLUMN is_active BOOLEAN NOT NULL DEFAULT TRUE;
