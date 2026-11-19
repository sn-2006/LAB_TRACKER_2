-- migrate:manual
-- 0003 forbid plaintext passwords (contract step, decision D4; live step L7 needs separate approval).
-- `migrate up` never applies this file implicitly: it must be named with `--to 0003`.
-- Run only after `hash-teacher-passwords --apply` and `--clear-plaintext` have succeeded.

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM teachers WHERE password_hash IS NULL) THEN
    RAISE EXCEPTION '0003 precondition failed: some teachers have no password hash';
  END IF;
  IF EXISTS (SELECT 1 FROM teachers WHERE password IS NOT NULL) THEN
    RAISE EXCEPTION '0003 precondition failed: plaintext passwords still present (run --clear-plaintext first)';
  END IF;
END $$;

ALTER TABLE teachers ALTER COLUMN password_hash SET NOT NULL;
ALTER TABLE teachers ADD CONSTRAINT teachers_no_plaintext_password CHECK (password IS NULL);
ALTER TABLE teachers DROP CONSTRAINT teachers_has_credential;
