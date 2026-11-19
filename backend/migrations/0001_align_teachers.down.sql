-- Reverts 0001 (restores the live baseline definition of teachers).
ALTER TABLE teachers DROP CONSTRAINT IF EXISTS teachers_email_key;
ALTER TABLE teachers DROP CONSTRAINT IF EXISTS teachers_login_id_key;
ALTER TABLE teachers
  ALTER COLUMN teacher_code DROP NOT NULL,
  ALTER COLUMN login_id DROP NOT NULL,
  ALTER COLUMN name DROP NOT NULL;
