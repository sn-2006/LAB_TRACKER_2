-- Reverts 0002. Allowed only while no password hash exists: dropping hashes after the plaintext
-- passwords were cleared would lock every user out. After hashing, roll back from the backup instead.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM teachers WHERE password_hash IS NOT NULL)
     OR EXISTS (SELECT 1 FROM students WHERE password_hash IS NOT NULL) THEN
    RAISE EXCEPTION '0002 down refused: password hashes exist; restore from the pre-migration backup instead';
  END IF;
END $$;

ALTER TABLE students DROP COLUMN is_active;
ALTER TABLE students DROP CONSTRAINT students_password_hash_format;
ALTER TABLE students DROP COLUMN password_hash;
ALTER TABLE teachers DROP CONSTRAINT teachers_has_credential;
ALTER TABLE teachers DROP CONSTRAINT teachers_password_hash_format;
ALTER TABLE teachers DROP COLUMN password_hash;
