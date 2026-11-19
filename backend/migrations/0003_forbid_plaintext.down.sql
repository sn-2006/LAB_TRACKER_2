-- Reverts 0003 (constraints only). Cleared plaintext passwords are NOT restored: they no longer exist.
ALTER TABLE teachers ADD CONSTRAINT teachers_has_credential CHECK (password IS NOT NULL OR password_hash IS NOT NULL);
ALTER TABLE teachers DROP CONSTRAINT teachers_no_plaintext_password;
ALTER TABLE teachers ALTER COLUMN password_hash DROP NOT NULL;
