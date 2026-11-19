'use strict';
// P4-6: admin password tools against a PostgreSQL TEST database (FR-AD-02, FR-AD-03, D4, D11).
// Skipped unless LAB_TRACKER_TEST_DATABASE is set (use `npm run test:db`).
const { test, describe, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { spawnSync } = require('child_process');
const bcrypt = require('bcryptjs');
const { integrationDatabase, poolFor, resetSchema, childEnv } = require('../../test-support/test-database');
const { MigrationRunner } = require('../../src/db/migration-runner');

const DB = integrationDatabase();
const SCRIPTS = path.join(__dirname, '..', '..', 'scripts');
// Fictional test passwords only.
const PW_A = 'fictional-plain-a';
const PW_B = 'fictional-plain-b';
const NEW_PW = 'new-fictional-password';

describe('password tools (PostgreSQL)', { skip: !DB && 'set LAB_TRACKER_TEST_DATABASE (npm run test:db)' }, () => {
  let pool;
  const q = async (sql, p) => (await pool.query(sql, p)).rows;
  const run = (script, args, input) => spawnSync(process.execPath, [path.join(SCRIPTS, script), ...args],
    { env: childEnv(DB), encoding: 'utf8', input });
  const noSecrets = (r, secrets) => {
    const out = r.stdout + r.stderr;
    for (const s of secrets) assert.ok(!out.includes(s), 'secret value printed');
    assert.ok(!/\$2[aby]\$/.test(out), 'hash printed');
  };

  before(() => { pool = poolFor(DB); });
  after(async () => { await resetSchema(pool, DB); await pool.end(); });
  beforeEach(async () => {
    await resetSchema(pool, DB);
    await new MigrationRunner({ pool }).up({ to: '0000' });
    await pool.query(`INSERT INTO teachers (teacher_code, login_id, password, name) VALUES
      ('T1', 'teacher.a', $1, 'A'), ('T2', 'teacher.b', $2, 'B')`, [PW_A, PW_B]);
    await pool.query("INSERT INTO students (usn, login_id, name) VALUES ('1XX24CS901', 'demo_student1', 'S')");
    await new MigrationRunner({ pool }).up();
  });

  test('hash tool refuses to run before migration 0002', async () => {
    await new MigrationRunner({ pool }).down();
    const r = run('hash-teacher-passwords.js', ['--database', DB]);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /apply migration 0002 first/);
  });

  test('dry run is read-only and prints counts only', async () => {
    const before = await q('SELECT * FROM teachers ORDER BY teacher_id');
    const r = run('hash-teacher-passwords.js', ['--database', DB]);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /Dry run \(read-only, nothing changed\)/);
    assert.match(r.stdout, /plaintext only \(to hash with --apply\) \.+ 2/);
    assert.deepEqual(await q('SELECT * FROM teachers ORDER BY teacher_id'), before);
    noSecrets(r, [PW_A, PW_B, 'teacher.a']);
  });

  test('--apply needs --yes; on a non-test database also --backup-verified (refused before connecting)', () => {
    assert.equal(run('hash-teacher-passwords.js', ['--database', DB, '--apply']).status, 2);
    const live = run('hash-teacher-passwords.js', ['--database', 'lab_tracker', '--apply', '--yes']);
    assert.equal(live.status, 2);
    assert.match(live.stderr, /--backup-verified/);
    assert.ok(!/Target database/.test(live.stdout));
    const clear = run('hash-teacher-passwords.js', ['--database', 'lab_tracker', '--clear-plaintext', '--yes']);
    assert.equal(clear.status, 2);
  });

  test('--apply hashes every plaintext password, keeps plaintext, verifies, and is idempotent', async () => {
    const r = run('hash-teacher-passwords.js', ['--database', DB, '--apply', '--yes']);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /Hashed: 2/);
    noSecrets(r, [PW_A, PW_B]);
    const rows = await q('SELECT login_id, password, password_hash FROM teachers ORDER BY teacher_id');
    assert.equal(await bcrypt.compare(PW_A, rows[0].password_hash), true);
    assert.equal(await bcrypt.compare(PW_B, rows[1].password_hash), true);
    assert.equal(rows[0].password, PW_A, 'plaintext kept until --clear-plaintext (D4)');
    const again = run('hash-teacher-passwords.js', ['--database', DB, '--apply', '--yes']);
    assert.match(again.stdout, /Hashed: 0/);
    assert.deepEqual(await q('SELECT password_hash FROM teachers ORDER BY teacher_id'), rows.map((x) => ({ password_hash: x.password_hash })));
  });

  test('--clear-plaintext clears only verified rows and reports mismatches (exit 1)', async () => {
    run('hash-teacher-passwords.js', ['--database', DB, '--apply', '--yes']);
    // Simulate a hash that does not belong to teacher B's plaintext.
    await pool.query("UPDATE teachers SET password_hash = $1 WHERE login_id = 'teacher.b'", [await bcrypt.hash('other-value-xyz', 10)]);
    const r = run('hash-teacher-passwords.js', ['--database', DB, '--clear-plaintext', '--yes']);
    assert.equal(r.status, 1);
    assert.match(r.stdout, /Plaintext cleared: 1 · not cleared \(hash does not verify\): 1/);
    noSecrets(r, [PW_A, PW_B]);
    const rows = await q('SELECT login_id, password FROM teachers ORDER BY teacher_id');
    assert.deepEqual(rows, [{ login_id: 'teacher.a', password: null }, { login_id: 'teacher.b', password: PW_B }]);
  });

  test('full contract: apply -> clear -> 0003 -> plaintext impossible', async () => {
    assert.equal(run('hash-teacher-passwords.js', ['--database', DB, '--apply', '--yes']).status, 0);
    assert.equal(run('hash-teacher-passwords.js', ['--database', DB, '--clear-plaintext', '--yes']).status, 0);
    assert.deepEqual(await new MigrationRunner({ pool }).up({ to: '0003' }), ['0003']);
    assert.equal((await q('SELECT count(*)::int AS n FROM teachers WHERE password IS NOT NULL'))[0].n, 0);
  });

  test('set-password (student, --stdin): policy enforced, hash stored, nothing printed', async () => {
    const short = run('set-password.js', ['--role', 'student', '--login-id', 'demo_student1', '--database', DB, '--yes', '--stdin'], 'short\n');
    assert.equal(short.status, 2);
    assert.match(short.stderr, /at least 10 characters/);
    const ok = run('set-password.js', ['--role', 'student', '--login-id', 'demo_student1', '--database', DB, '--yes', '--stdin'], NEW_PW + '\n');
    assert.equal(ok.status, 0, ok.stderr);
    noSecrets(ok, [NEW_PW]);
    const [row] = await q("SELECT password_hash FROM students WHERE login_id = 'demo_student1'");
    assert.equal(await bcrypt.compare(NEW_PW, row.password_hash), true);
    const unknown = run('set-password.js', ['--role', 'student', '--login-id', 'ghost', '--database', DB, '--yes', '--stdin'], NEW_PW);
    assert.equal(unknown.status, 1);
  });

  test('set-password refuses argument passwords, and teachers that still have plaintext', async () => {
    const arg = run('set-password.js', ['--role', 'student', '--login-id', 'demo_student1', '--database', DB, '--yes', '--password', NEW_PW]);
    assert.equal(arg.status, 2);
    const t = run('set-password.js', ['--role', 'teacher', '--login-id', 'teacher.a', '--database', DB, '--yes', '--stdin'], NEW_PW);
    assert.equal(t.status, 1);
    assert.match(t.stderr, /still has a plaintext password/);
    run('hash-teacher-passwords.js', ['--database', DB, '--apply', '--yes']);
    run('hash-teacher-passwords.js', ['--database', DB, '--clear-plaintext', '--yes']);
    const t2 = run('set-password.js', ['--role', 'teacher', '--login-id', 'teacher.a', '--database', DB, '--yes', '--stdin'], NEW_PW);
    assert.equal(t2.status, 0, t2.stderr);
    const [row] = await q("SELECT password_hash FROM teachers WHERE login_id = 'teacher.a'");
    assert.equal(await bcrypt.compare(NEW_PW, row.password_hash), true);
  });

  test('set-password on a non-test database is refused without --backup-verified', () => {
    const r = run('set-password.js', ['--role', 'student', '--login-id', 'x', '--database', 'lab_tracker', '--yes', '--stdin'], NEW_PW);
    assert.equal(r.status, 2);
    assert.match(r.stderr, /--backup-verified/);
  });
});
