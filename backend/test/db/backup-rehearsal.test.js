'use strict';
// P4-9 preparation: backup (L1) and rehearsal (L2) tools, exercised ONLY on test databases
// (lab_tracker_test as the "source", lab_tracker_rehearsal_test as the scratch target; decision D2).
// The source is a synthetic live-like database: 0000 schema, no migration history, fictional rows.
// Skipped unless LAB_TRACKER_TEST_DATABASE is set (use `npm run test:db`).
const { test, describe, before, after, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { integrationDatabase, poolFor, resetSchema, childEnv, dropDatabase } = require('../../test-support/test-database');
const { loadMigrations } = require('../../src/db/migration-runner');

const DB = integrationDatabase();
const SCRATCH = 'lab_tracker_rehearsal_test';
const SCRIPTS = path.join(__dirname, '..', '..', 'scripts');
const PLAIN = 'fictional-teacher-pw';

describe('backup and rehearsal tools (PostgreSQL)', { skip: !DB && 'set LAB_TRACKER_TEST_DATABASE (npm run test:db)' }, () => {
  let pool;
  let outDir;
  const run = (script, args) => spawnSync(process.execPath, [path.join(SCRIPTS, script), ...args], { env: childEnv(DB), encoding: 'utf8' });

  async function buildLiveLike() {
    await resetSchema(pool, DB);
    await pool.query(loadMigrations().find((m) => m.version === '0000').up);
    await pool.query("INSERT INTO teachers (teacher_code, login_id, password, name) VALUES ('T1', 'demo.teacher', $1, 'Demo')", [PLAIN]);
    await pool.query("INSERT INTO students (usn, name, login_id) VALUES ('1XX24CS901','S1','s1'), ('1XX24CS902','S2','s2')");
    await pool.query("INSERT INTO lab_sessions (lab_name) VALUES ('Demo lab')");
    await pool.query("INSERT INTO active_lab_sessions (lab_id, start_time, end_time) VALUES (1, now() - interval '2 hours', now() - interval '1 hour')");
    await pool.query("INSERT INTO student_lab_sessions (usn, lab_id, login_time) VALUES ('1XX24CS901', 1, now() - interval '90 minutes')");
  }

  function backup() {
    const r = run('db-backup.js', ['--database', DB, '--out', outDir, '--verify-restore', SCRATCH]);
    assert.equal(r.status, 0, r.stderr);
    const dir = path.join(outDir, fs.readdirSync(outDir).find((d) => d.startsWith(`${DB}-`)));
    return { r, dir, dump: path.join(dir, `${DB}.dump`) };
  }

  before(() => { pool = poolFor(DB); });
  after(async () => { await resetSchema(pool, DB); await pool.end(); await dropDatabase(SCRATCH); });
  beforeEach(async () => {
    outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'labtracker-backup-'));
    await buildLiveLike();
  });
  afterEach(() => { fs.rmSync(outDir, { recursive: true, force: true }); });

  test('backup refuses an output directory inside the repository', () => {
    const r = run('db-backup.js', ['--database', DB, '--out', path.join(__dirname, 'nope')]);
    assert.equal(r.status, 2);
    assert.match(r.stderr, /outside the repository/);
    assert.equal(fs.existsSync(path.join(__dirname, 'nope')), false);
  });

  test('backup writes dump, schema, row counts and checksums; verify-restore matches; scratch dropped', async () => {
    const { r, dir } = backup();
    assert.match(r.stdout, /Restore check passed: 8 tables, row counts identical/);
    assert.deepEqual(fs.readdirSync(dir).sort(), ['SHA256SUMS', `${DB}.dump`, `${DB}.schema.sql`, 'row-counts.json'].sort());
    for (const line of fs.readFileSync(path.join(dir, 'SHA256SUMS'), 'utf8').trim().split('\n')) {
      const [sum, name] = line.split(/\s+/);
      assert.equal(crypto.createHash('sha256').update(fs.readFileSync(path.join(dir, name))).digest('hex'), sum, name);
    }
    assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'row-counts.json'), 'utf8')).teachers, 1);
    const exists = await pool.query('SELECT 1 FROM pg_database WHERE datname = $1', [SCRATCH]);
    assert.equal(exists.rowCount, 0, 'scratch database dropped');
    assert.ok(!(r.stdout + r.stderr).includes(PLAIN));
    const pw = childEnv(DB).PGPASSWORD;
    if (pw) assert.ok(!(r.stdout + r.stderr).includes(pw));
  });

  test('backup only reads the source', async () => {
    const before = (await pool.query('SELECT * FROM teachers')).rows;
    backup();
    assert.deepEqual((await pool.query('SELECT * FROM teachers')).rows, before);
    assert.equal((await pool.query("SELECT to_regclass('public.schema_migrations') IS NULL AS absent")).rows[0].absent, true);
  });

  test('rehearsal with --contract on the backup passes and leaves the source untouched', async () => {
    const { dump } = backup();
    const r = run('db-rehearsal.js', ['--dump', dump, '--contract']);
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.match(r.stdout, /fingerprint check: matches baseline/);
    // Every non-manual migration (0001, 0002, 0004-0009 and later phases); 0003 comes last.
    const expected = loadMigrations().filter((m) => m.version !== '0000' && !m.manual).map((m) => m.version).join(', ');
    assert.ok(expected.startsWith('0001, 0002, 0004, 0005, 0006, 0007, 0008, 0009'));
    assert.ok(r.stdout.split(/\r?\n/).some((l) => l.endsWith(`applied: ${expected}`)), expected);
    assert.match(r.stdout, /applied: 0003\r?\n/, '0003 last, after clearing');
    assert.match(r.stdout, /Hashed: 1/);
    assert.match(r.stdout, /Plaintext cleared: 1/);
    assert.match(r.stdout, /row counts unchanged: yes · teachers 1, without hash 0, with plaintext 0/);
    assert.match(r.stdout, /REHEARSAL PASSED/);
    assert.ok(!r.stdout.includes(PLAIN) && !/\$2[aby]\$/.test(r.stdout));
    assert.equal((await pool.query('SELECT password FROM teachers')).rows[0].password, PLAIN, 'source unchanged');
    assert.equal((await pool.query('SELECT 1 FROM pg_database WHERE datname = $1', [SCRATCH])).rowCount, 0);
  });

  test('rehearsal stops at the fingerprint check when the schema differs from the baseline', async () => {
    await pool.query('ALTER TABLE students ADD COLUMN surprise TEXT');
    const { dump } = backup();
    const r = run('db-rehearsal.js', ['--dump', dump]);
    assert.equal(r.status, 1);
    assert.match(r.stdout, /unexpected column: .*surprise/);
    assert.match(r.stderr, /Baseline fingerprint mismatch/);
    assert.equal((await pool.query('SELECT 1 FROM pg_database WHERE datname = $1', [SCRATCH])).rowCount, 0);
  });

  test('rehearsal refuses a target that is not a test database', () => {
    const r = run('db-rehearsal.js', ['--dump', __filename, '--target', 'lab_tracker']);
    assert.equal(r.status, 2);
  });
});
