-- 0001 align teachers with the intended DDL (change group [B], schema-comparison D1-D3).
-- Adds UNIQUE (login_id), UNIQUE (email) and NOT NULL on teacher_code, login_id, name.
-- Precondition (verified on the live DB 2026-11-18: 0 duplicates, 0 NULLs) is re-checked here;
-- on failure the whole migration rolls back. Messages never contain row values.

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM teachers WHERE teacher_code IS NULL OR login_id IS NULL OR name IS NULL) THEN
    RAISE EXCEPTION '0001 precondition failed: teachers has NULL teacher_code, login_id or name';
  END IF;
  IF EXISTS (SELECT 1 FROM teachers GROUP BY login_id HAVING count(*) > 1) THEN
    RAISE EXCEPTION '0001 precondition failed: duplicate teachers.login_id values';
  END IF;
  IF EXISTS (SELECT 1 FROM teachers WHERE email IS NOT NULL GROUP BY email HAVING count(*) > 1) THEN
    RAISE EXCEPTION '0001 precondition failed: duplicate teachers.email values';
  END IF;
END $$;

ALTER TABLE teachers
  ALTER COLUMN teacher_code SET NOT NULL,
  ALTER COLUMN login_id SET NOT NULL,
  ALTER COLUMN name SET NOT NULL;

ALTER TABLE teachers ADD CONSTRAINT teachers_login_id_key UNIQUE (login_id);
ALTER TABLE teachers ADD CONSTRAINT teachers_email_key UNIQUE (email);
