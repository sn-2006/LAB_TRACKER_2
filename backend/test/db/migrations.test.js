'use strict';
// P4-5: migration runner and migrations 0000-0003 against a real PostgreSQL TEST database.
// Skipped unless LAB_TRACKER_TEST_DATABASE is set (use `npm run test:db`).
const { test, describe, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { integrationDatabase, poolFor, resetSchema, childEnv } = require('../../test-support/test-database');
const {
  MigrationRunner, MigrationError, loadMigrations, diffFingerprints, MIGRATIONS_DIR,
} = require('../../src/db/migration-runner');

const DB = integrationDatabase();
const FINGERPRINT = path.join(MIGRATIONS_DIR, '0000_baseline.fingerprint.json');
const MIGRATE = path.join(__dirname, '..', '..', 'scripts', 'migrate.js');
const HASH = '$2b$10$' + 'a'.repeat(53); // syntactically valid bcrypt string (no real password)

describe('migrations (PostgreSQL)', { skip: !DB && 'set LAB_TRACKER_TEST_DATABASE (npm run test:db)' }, () => {
  let pool;
  const runner = (opts = {}) => new MigrationRunner({ pool, ...opts });
  const q = async (sql, params) => (await pool.query(sql, params)).rows;
  const baselineSql = () => loadMigrations().find((m) => m.version === '0000').up;
  const codeOf = async (p) => { try { await p; } catch (e) { return e.code; } return 'NO_ERROR'; };

  before(() => { pool = poolFor(DB); });
  after(async () => { await resetSchema(pool, DB); await pool.end(); });
  beforeEach(async () => { await resetSchema(pool, DB); });

  test('fresh database: up applies 0000-0002 and stops before manual 0003', async () => {
    assert.deepEqual(await runner().up(), ['0000', '0001', '0002']);
    const s = await runner().status();
    assert.deepEqual(s.migrations.map((m) => m.state), ['applied', 'applied', 'applied', 'pending']);
    assert.equal(s.migrations[3].manual, true);
  });

  test('re-running up is a no-op', async () => {
    await runner().up();
    assert.deepEqual(await runner().up(), []);
    assert.equal((await q('SELECT count(*)::int AS n FROM schema_migrations'))[0].n, 3);
  });

  test('the stored baseline fingerprint equals a database built by 0000', async () => {
    await runner().up({ to: '0000' });
    const diff = diffFingerprints(JSON.parse(fs.readFileSync(FINGERPRINT, 'utf8')), await runner().fingerprint());
    assert.deepEqual(diff, []);
  });

  test('status, plan and fingerprint are read-only (no tracking table is created)', async () => {
    await runner().status();
    await runner().plan();
    await runner().fingerprint();
    assert.equal((await q("SELECT to_regclass('public.schema_migrations') IS NULL AS absent"))[0].absent, true);
  });

  test('baseline records 0000 on a live-like database without running DDL, then up continues', async () => {
    await pool.query(baselineSql()); // simulates the existing live schema (no history)
    await pool.query("INSERT INTO teachers (teacher_code, login_id, password, name) VALUES ('T1', 'demo.teacher', 'fictional-plain', 'Demo')");
    assert.equal(await codeOf(runner().up()), 'NOT_BASELINED');
    await runner().baseline({ expectedFingerprint: JSON.parse(fs.readFileSync(FINGERPRINT, 'utf8')) });
    const rows = await q('SELECT version, baseline FROM schema_migrations');
    assert.deepEqual(rows, [{ version: '0000', baseline: true }]);
    assert.deepEqual(await runner().up(), ['0001', '0002']);
    assert.equal((await q('SELECT count(*)::int AS n FROM teachers'))[0].n, 1, 'data preserved');
  });

  test('baseline refuses a mismatching catalogue and an empty database, writing nothing', async () => {
    const expected = JSON.parse(fs.readFileSync(FINGERPRINT, 'utf8'));
    assert.equal(await codeOf(runner().baseline({ expectedFingerprint: expected })), 'EMPTY_DATABASE');
    await pool.query(baselineSql());
    await pool.query('ALTER TABLE teachers ADD COLUMN extra TEXT');
    assert.equal(await codeOf(runner().baseline({ expectedFingerprint: expected })), 'FINGERPRINT_MISMATCH');
    assert.equal((await q("SELECT to_regclass('public.schema_migrations') IS NULL AS absent"))[0].absent, true);
  });

  test('a modified applied migration is refused (checksum)', async () => {
    await runner().up();
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'labtracker-migrations-'));
    try {
      for (const f of fs.readdirSync(MIGRATIONS_DIR)) fs.copyFileSync(path.join(MIGRATIONS_DIR, f), path.join(dir, f));
      fs.appendFileSync(path.join(dir, '0001_align_teachers.up.sql'), '\n-- edited\n');
      assert.equal(await codeOf(runner({ dir }).up()), 'CHECKSUM_MISMATCH');
      assert.equal((await runner({ dir }).status()).migrations[1].state, 'CHECKSUM MISMATCH');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  test('concurrent runners: the advisory lock serialises them; each migration applied once', async () => {
    const results = await Promise.all([runner().up(), runner().up(), runner().up()]);
    assert.deepEqual(results.flat().sort(), ['0000', '0001', '0002']);
    assert.equal((await q('SELECT count(*)::int AS n FROM schema_migrations'))[0].n, 3);
  });

  test('down/up round trip for 0002 and 0001', async () => {
    await runner().up();
    assert.deepEqual(await runner().down({ steps: 2 }), ['0002', '0001']);
    const cols = await q("SELECT column_name FROM information_schema.columns WHERE table_name = 'teachers' AND column_name = 'password_hash'");
    assert.equal(cols.length, 0);
    assert.deepEqual(await runner().up(), ['0001', '0002']);
  });

  test('down refuses the baseline', async () => {
    await runner().up({ to: '0000' });
    assert.equal(await codeOf(runner().down()), 'IRREVERSIBLE');
  });

  test('0001 fails atomically on duplicate login IDs and leaves no partial change', async () => {
    await runner().up({ to: '0000' });
    await pool.query("INSERT INTO teachers (teacher_code, login_id, password, name) VALUES ('T1','dup','x','A'), ('T2','dup','y','B')");
    const err = await runner().up().catch((e) => e);
    assert.ok(err instanceof MigrationError);
    assert.match(err.message, /duplicate teachers\.login_id/);
    assert.ok(!err.message.includes('dup\''), 'no row values in the message');
    assert.deepEqual((await q('SELECT version FROM schema_migrations')).map((r) => r.version), ['0000']);
    const nn = await q("SELECT is_nullable FROM information_schema.columns WHERE table_name='teachers' AND column_name='login_id'");
    assert.equal(nn[0].is_nullable, 'YES');
  });

  test('0001 enforces UNIQUE login_id/email and NOT NULL name', async () => {
    await runner().up();
    await pool.query("INSERT INTO teachers (teacher_code, login_id, password, name, email) VALUES ('T1','a','x','A','a@example.test')");
    assert.equal(await codeOf(pool.query("INSERT INTO teachers (teacher_code, login_id, password, name) VALUES ('T2','a','x','B')")), '23505');
    assert.equal(await codeOf(pool.query("INSERT INTO teachers (teacher_code, login_id, password, name, email) VALUES ('T3','b','x','C','a@example.test')")), '23505');
    assert.equal(await codeOf(pool.query("INSERT INTO teachers (teacher_code, login_id, password) VALUES ('T4','c','x')")), '23502');
  });

  test('0002: hash format CHECK, credential CHECK, students.is_active default', async () => {
    await runner().up();
    assert.equal(await codeOf(pool.query("INSERT INTO teachers (teacher_code, login_id, name, password_hash) VALUES ('T1','a','A','plaintext')")), '23514');
    assert.equal(await codeOf(pool.query("INSERT INTO teachers (teacher_code, login_id, name) VALUES ('T1','a','A')")), '23514');
    await pool.query("INSERT INTO teachers (teacher_code, login_id, name, password_hash) VALUES ('T1','a','A',$1)", [HASH]);
    await pool.query("INSERT INTO students (usn, login_id) VALUES ('U1','s1')");
    assert.deepEqual(await q('SELECT is_active, password_hash FROM students'), [{ is_active: true, password_hash: null }]);
    assert.equal(await codeOf(pool.query("UPDATE students SET password_hash = 'x'")), '23514');
  });

  test('0002 down is refused once hashes exist', async () => {
    await runner().up();
    await pool.query("INSERT INTO teachers (teacher_code, login_id, name, password_hash) VALUES ('T1','a','A',$1)", [HASH]);
    const err = await runner().down().catch((e) => e);
    assert.match(err.message, /password hashes exist/);
    assert.deepEqual((await q('SELECT version FROM schema_migrations ORDER BY 1')).map((r) => r.version), ['0000', '0001', '0002']);
  });

  test('0003 (manual): only with --to, only after plaintext is cleared; then plaintext is impossible', async () => {
    await runner().up();
    await pool.query("INSERT INTO teachers (teacher_code, login_id, name, password, password_hash) VALUES ('T1','a','A','fictional-plain',$1)", [HASH]);
    assert.deepEqual(await runner().up(), [], 'not applied implicitly');
    const err = await runner().up({ to: '0003' }).catch((e) => e);
    assert.match(err.message, /plaintext passwords still present/);
    await pool.query('UPDATE teachers SET password = NULL');
    assert.deepEqual(await runner().up({ to: '0003' }), ['0003']);
    assert.equal(await codeOf(pool.query("UPDATE teachers SET password = 'again'")), '23514');
    assert.equal(await codeOf(pool.query("INSERT INTO teachers (teacher_code, login_id, name) VALUES ('T2','b','B')")), '23502');
    assert.deepEqual(await runner().down(), ['0003']);
  });

  test('CLI: guards refuse before connecting; status and up work on the test database', () => {
    const run = (...args) => spawnSync(process.execPath, [MIGRATE, ...args], { env: childEnv(DB), encoding: 'utf8' });
    assert.equal(run('status').status, 2);
    assert.equal(run('up', '--database', DB).status, 2, 'needs --yes');
    const live = run('up', '--database', 'lab_tracker', '--yes');
    assert.equal(live.status, 2);
    assert.match(live.stderr, /--backup-verified/);
    assert.ok(!/Target database/.test(live.stdout), 'refused before connecting');
    assert.equal(run('fingerprint', '--write', '--database', 'lab_tracker').status, 2);
    const up = run('up', '--database', DB, '--yes');
    assert.equal(up.status, 0, up.stderr);
    const st = run('status', '--database', DB);
    assert.equal(st.status, 0);
    assert.match(st.stdout, /0002 {2}credentials\s+applied/);
    for (const out of [up.stdout + up.stderr, st.stdout + st.stderr]) {
      const pw = childEnv(DB).PGPASSWORD;
      if (pw) assert.ok(!out.includes(pw), 'password printed');
    }
  });
});
