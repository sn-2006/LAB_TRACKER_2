#!/usr/bin/env node
'use strict';
// Sets (or resets) the password of one teacher, student or Lab Assistant (FR-AD-02, D11; Phase 9C).
// Run from backend/:
//   npm run set-password -- --role student|teacher|lab_assistant --login-id <id> --database <name> --yes [--stdin]
// The password is typed at a hidden prompt (twice) or piped on stdin with --stdin. It is never
// accepted as an argument and never printed. Policy: at least 10 characters, at most 72 bytes.
// Teachers: refused while the teacher still has a plaintext password (finish the plaintext
// migration first: hash-teacher-passwords --apply / --clear-plaintext). Requires migration 0002.
// Non-"_test" databases additionally require --backup-verified.
const {
  UsageError, parseArgs, requireDatabase, assertWriteAllowed, createPool, describeTarget, runCli,
} = require('../src/db/cli-support');
const { BcryptPasswordHasher, checkPasswordPolicy, PasswordPolicyError } = require('../src/security/password-hasher');
const { readPasswordFromStdin, promptNewPassword } = require('../src/security/password-input');

const TABLE = { teacher: 'teachers', student: 'students', lab_assistant: 'lab_assistants' };

async function main(argv) {
  const { flags } = parseArgs(argv);
  const database = requireDatabase(flags);
  const role = flags.role;
  if (!Object.prototype.hasOwnProperty.call(TABLE, role)) throw new UsageError('--role must be teacher, student or lab_assistant');
  const loginId = flags['login-id'];
  if (typeof loginId !== 'string' || loginId.length === 0 || loginId.length > 128) throw new UsageError('--login-id <id> is required');
  if (flags.password !== undefined) throw new UsageError('passwords are never accepted as arguments: use the prompt or --stdin');
  assertWriteAllowed(flags, database);
  const cost = Number(process.env.BCRYPT_COST || 10);

  const password = flags.stdin === true ? await readPasswordFromStdin() : await promptNewPassword();
  try {
    checkPasswordPolicy(password);
  } catch (error) {
    if (error instanceof PasswordPolicyError) throw new UsageError(error.message);
    throw error;
  }
  const hash = await new BcryptPasswordHasher({ cost }).hash(password);

  console.log(`Target database: ${describeTarget(database)}`);
  const pool = createPool(database);
  try {
    // Table names come from the fixed map above, never from input.
    const result = role === 'teacher'
      ? await pool.query(
        'UPDATE teachers SET password_hash = $1 WHERE login_id = $2 AND password IS NULL RETURNING teacher_id', [hash, loginId])
      : role === 'student'
        ? await pool.query('UPDATE students SET password_hash = $1 WHERE login_id = $2 RETURNING usn', [hash, loginId])
        : await pool.query('UPDATE lab_assistants SET password_hash = $1 WHERE lower(login_id) = lower($2) RETURNING assistant_id', [hash, loginId]);
    if (result.rowCount === 1) {
      console.log(`Password set for 1 ${role}.`);
      return 0;
    }
    if (role === 'teacher') {
      const exists = await pool.query('SELECT (password IS NOT NULL) AS has_plaintext FROM teachers WHERE login_id = $1', [loginId]);
      if (exists.rowCount === 1 && exists.rows[0].has_plaintext) {
        console.error('Refused: this teacher still has a plaintext password. Complete hash-teacher-passwords --apply and --clear-plaintext first.');
        return 1;
      }
    }
    console.error(`No ${role} with that login ID.`);
    return 1;
  } finally {
    await pool.end();
  }
}

if (require.main === module) runCli(main);

module.exports = { main };
