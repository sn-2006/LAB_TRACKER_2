'use strict';
// P4-5 and Phase 5: migration runner and migrations 0000-0009 against a real PostgreSQL TEST database.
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
    // 0000-0009 (Phase 4-8) plus later migrations (Phase 9: 0010+), all pending after 0002.
    assert.equal(s.migrations.length, loadMigrations().length);
    assert.ok(s.migrations.length >= 10);
    assert.deepEqual(
      s.migrations.map((m) => m.state),
      ['applied', 'applied', 'applied', ...s.migrations.slice(3).map(() => 'pending')]
    );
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

  test('0004: occurrence lifecycle columns and interval validity constraint', async () => {
    await runner().up({ to: '0003' });
    assert.deepEqual(await runner().up({ to: '0004' }), ['0004']);

    // Check columns exist on active_lab_sessions
    const cols = (await q("SELECT column_name FROM information_schema.columns WHERE table_name = 'active_lab_sessions'")).map((r) => r.column_name);
    assert.ok(cols.includes('created_by'));
    assert.ok(cols.includes('cancelled_at'));
    assert.ok(cols.includes('ended_at'));
    assert.ok(cols.includes('attendance_finalized_at'));

    // Insert lab definition
    await pool.query("INSERT INTO lab_sessions (lab_id, lab_name) VALUES (1, 'Test lab')");

    // Invalid interval: end_time <= start_time -> 23514
    const badSql = "INSERT INTO active_lab_sessions (lab_id, start_time, end_time) VALUES (1, '2026-11-19 10:00:00', '2026-11-19 09:00:00')";
    assert.equal(await codeOf(pool.query(badSql)), '23514');

    // Equal interval: end_time = start_time -> 23514
    const equalSql = "INSERT INTO active_lab_sessions (lab_id, start_time, end_time) VALUES (1, '2026-11-19 10:00:00', '2026-11-19 10:00:00')";
    assert.equal(await codeOf(pool.query(equalSql)), '23514');

    // Valid interval -> succeeds
    const goodSql = "INSERT INTO active_lab_sessions (lab_id, start_time, end_time) VALUES (1, '2026-11-19 10:00:00', '2026-11-19 11:00:00') RETURNING lab_session_id";
    const res = await pool.query(goodSql);
    assert.ok(res.rows[0].lab_session_id > 0);

    // Rollback 0004
    assert.deepEqual(await runner().down(), ['0004']);
    const revertedCols = (await q("SELECT column_name FROM information_schema.columns WHERE table_name = 'active_lab_sessions'")).map((r) => r.column_name);
    assert.ok(!revertedCols.includes('created_by'));
    assert.ok(!revertedCols.includes('cancelled_at'));
  });

  test('0005: lab_participations table, foreign keys and constraints', async () => {
    await runner().up({ to: '0004' });
    assert.deepEqual(await runner().up({ to: '0005' }), ['0005']);

    // Seed student, lab and occurrence
    await pool.query("INSERT INTO students (usn, name, login_id) VALUES ('1XX24CS901', 'Alice', 'alice')");
    await pool.query("INSERT INTO lab_sessions (lab_id, lab_name) VALUES (1, 'Test lab')");
    const alsRes = await pool.query("INSERT INTO active_lab_sessions (lab_id, start_time, end_time) VALUES (1, '2026-11-19 10:00:00', '2026-11-19 11:00:00') RETURNING lab_session_id");
    const sessionId = alsRes.rows[0].lab_session_id;

    // Valid participation
    await pool.query(
      'INSERT INTO lab_participations (lab_session_id, usn, first_joined_at, last_seen_at) VALUES ($1, $2, now(), now())',
      [sessionId, '1XX24CS901']
    );

    // Duplicate (lab_session_id, usn) -> 23505
    assert.equal(
      await codeOf(pool.query('INSERT INTO lab_participations (lab_session_id, usn) VALUES ($1, $2)', [sessionId, '1XX24CS901'])),
      '23505'
    );

    // Invalid student FK -> 23503
    assert.equal(
      await codeOf(pool.query('INSERT INTO lab_participations (lab_session_id, usn) VALUES ($1, $2)', [sessionId, 'NONEXISTENT'])),
      '23503'
    );

    // Rollback 0005
    assert.deepEqual(await runner().down(), ['0005']);
    assert.equal((await q("SELECT to_regclass('public.lab_participations') IS NULL AS absent"))[0].absent, true);
  });

  test('0006: active connections tracking and single open session index', async () => {
    await runner().up({ to: '0005' });
    assert.deepEqual(await runner().up({ to: '0006' }), ['0006']);

    await pool.query("INSERT INTO students (usn, name, login_id) VALUES ('1XX24CS901', 'Alice', 'alice')");
    await pool.query("INSERT INTO lab_sessions (lab_id, lab_name) VALUES (1, 'Test lab')");

    // Open connection 1 for Alice
    await pool.query("INSERT INTO student_lab_sessions (usn, lab_id, login_time) VALUES ('1XX24CS901', 1, now())");

    // Second open connection for Alice -> 23505 (partial unique index)
    assert.equal(
      await codeOf(pool.query("INSERT INTO student_lab_sessions (usn, lab_id, login_time) VALUES ('1XX24CS901', 1, now())")),
      '23505'
    );

    // Close connection 1 with valid close_reason
    await pool.query("UPDATE student_lab_sessions SET logout_time = now(), close_reason = 'STUDENT_EXIT' WHERE usn = '1XX24CS901'");

    // Second connection for Alice now succeeds because connection 1 is closed
    await pool.query("INSERT INTO student_lab_sessions (usn, lab_id, login_time) VALUES ('1XX24CS901', 1, now())");

    // Invalid close_reason -> 23514
    assert.equal(
      await codeOf(pool.query("UPDATE student_lab_sessions SET close_reason = 'INVALID_REASON' WHERE logout_time IS NULL")),
      '23514'
    );

    // Rollback 0006
    assert.deepEqual(await runner().down(), ['0006']);
    const cols = (await q("SELECT column_name FROM information_schema.columns WHERE table_name = 'student_lab_sessions'")).map((r) => r.column_name);
    assert.ok(!cols.includes('participation_id'));
    assert.ok(!cols.includes('close_reason'));
  });

  test('0007: activity_logs and file_snapshots event storage with UUID deduplication', async () => {
    await runner().up({ to: '0006' });
    assert.deepEqual(await runner().up({ to: '0007' }), ['0007']);

    await pool.query("INSERT INTO students (usn, name, login_id) VALUES ('1XX24CS901', 'Alice', 'alice')");
    await pool.query("INSERT INTO lab_sessions (lab_id, lab_name) VALUES (1, 'Test lab')");
    await pool.query("INSERT INTO student_lab_sessions (usn, lab_id, login_time) VALUES ('1XX24CS901', 1, now())");

    const eventId = 'a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d';

    // Activity log with UUID
    await pool.query(
      "INSERT INTO activity_logs (student_lab_id, command, event_id, event_type, seq) VALUES (1, 'ls -la', $1, 'command', 1)",
      [eventId]
    );

    // Duplicate event_id in activity_logs -> 23505
    assert.equal(
      await codeOf(pool.query(
        "INSERT INTO activity_logs (student_lab_id, command, event_id, event_type, seq) VALUES (1, 'pwd', $1, 'command', 2)",
        [eventId]
      )),
      '23505'
    );

    // Invalid activity_logs event_type -> 23514
    assert.equal(
      await codeOf(pool.query(
        "INSERT INTO activity_logs (student_lab_id, command, event_type) VALUES (1, 'ls', 'unknown.event')"
      )),
      '23514'
    );

    // File snapshot with UUID
    const fileEventId = 'f1e2d3c4-b5a6-4f7e-8d9c-0b1a2f3e4d5c';
    await pool.query(
      "INSERT INTO file_snapshots (student_lab_id, file_name, relative_path, event_id, event_type, seq) VALUES (1, 'main.c', 'src/main.c', $1, 'created', 1)",
      [fileEventId]
    );

    // Duplicate event_id in file_snapshots -> 23505
    assert.equal(
      await codeOf(pool.query(
        "INSERT INTO file_snapshots (student_lab_id, file_name, relative_path, event_id, event_type, seq) VALUES (1, 'main.c', 'src/main.c', $1, 'modified', 2)",
        [fileEventId]
      )),
      '23505'
    );

    // Rollback 0007
    assert.deepEqual(await runner().down(), ['0007']);
    const actCols = (await q("SELECT column_name FROM information_schema.columns WHERE table_name = 'activity_logs'")).map((r) => r.column_name);
    assert.ok(!actCols.includes('event_id'));
    assert.ok(!actCols.includes('event_type'));
  });

  test('0008: attendance_records table, composite PK, status check and constraints', async () => {
    await runner().up({ to: '0007' });
    assert.deepEqual(await runner().up({ to: '0008' }), ['0008']);

    await pool.query("INSERT INTO students (usn, name, login_id) VALUES ('1XX24CS901', 'Alice', 'alice')");
    await pool.query("INSERT INTO lab_sessions (lab_id, lab_name) VALUES (1, 'Test lab')");
    const alsRes = await pool.query("INSERT INTO active_lab_sessions (lab_id, start_time, end_time) VALUES (1, '2026-11-19 10:00:00', '2026-11-19 11:00:00') RETURNING lab_session_id");
    const sessionId = alsRes.rows[0].lab_session_id;

    // Valid attendance record
    await pool.query(
      'INSERT INTO attendance_records (lab_session_id, usn, status, connected_seconds, policy_id) VALUES ($1, $2, $3, $4, $5)',
      [sessionId, '1XX24CS901', 'present', 3600, 'ThresholdAttendancePolicy']
    );

    // Duplicate composite PK -> 23505
    assert.equal(
      await codeOf(pool.query(
        'INSERT INTO attendance_records (lab_session_id, usn, status, connected_seconds, policy_id) VALUES ($1, $2, $3, $4, $5)',
        [sessionId, '1XX24CS901', 'late', 1800, 'ThresholdAttendancePolicy']
      )),
      '23505'
    );

    // Invalid status -> 23514
    assert.equal(
      await codeOf(pool.query(
        'INSERT INTO attendance_records (lab_session_id, usn, status, connected_seconds, policy_id) VALUES ($1, $2, $3, $4, $5)',
        [sessionId, '1XX24CS901', 'excused', 0, 'ThresholdAttendancePolicy']
      )),
      '23514'
    );

    // Negative connected_seconds -> 23514
    assert.equal(
      await codeOf(pool.query(
        'INSERT INTO attendance_records (lab_session_id, usn, status, connected_seconds, policy_id) VALUES ($1, $2, $3, $4, $5)',
        [sessionId, '1XX24CS901', 'absent', -1, 'ThresholdAttendancePolicy']
      )),
      '23514'
    );

    // Rollback 0008
    assert.deepEqual(await runner().down(), ['0008']);
    assert.equal((await q("SELECT to_regclass('public.attendance_records') IS NULL AS absent"))[0].absent, true);
  });

  test('0009: performance and foreign-key indexes verification and rollback', async () => {
    await runner().up({ to: '0008' });
    assert.deepEqual(await runner().up({ to: '0009' }), ['0009']);

    const indexRows = await q("SELECT indexname FROM pg_indexes WHERE schemaname = 'public'");
    const indexNames = indexRows.map((r) => r.indexname);

    const expectedIndexes = [
      'idx_als_time_window',
      'idx_als_created_by',
      'idx_als_lab_id',
      'idx_lp_lab_session_id',
      'idx_lp_usn',
      'idx_sls_usn',
      'idx_sls_participation_id',
      'idx_sls_lab_id',
      'idx_al_participation_occurred',
      'idx_al_student_lab_id',
      'idx_fs_participation_occurred',
      'idx_fs_student_lab_id',
      'idx_ar_usn',
    ];

    for (const name of expectedIndexes) {
      assert.ok(indexNames.includes(name), `Missing expected index ${name}`);
    }

    // Rollback 0009
    assert.deepEqual(await runner().down(), ['0009']);
    const afterRollbackRows = await q("SELECT indexname FROM pg_indexes WHERE schemaname = 'public'");
    const afterNames = afterRollbackRows.map((r) => r.indexname);
    for (const name of expectedIndexes) {
      assert.ok(!afterNames.includes(name), `Index ${name} was not dropped by rollback`);
    }
  });

  test('Full migration round trip 0000..0009 and rollback', async () => {
    // Fresh DB: up to 0009
    const applied = await runner().up({ to: '0009' });
    assert.deepEqual(applied, ['0000', '0001', '0002', '0003', '0004', '0005', '0006', '0007', '0008', '0009']);

    const s = await runner().status();
    assert.equal(s.migrations.slice(0, 10).every((m) => m.state === 'applied'), true, '0000-0009 applied (later ones are not part of this round trip)');

    // Re-running up is a no-op
    assert.deepEqual(await runner().up({ to: '0009' }), []);

    // Revert 6 steps (0009..0004)
    const reverted = await runner().down({ steps: 6 });
    assert.deepEqual(reverted, ['0009', '0008', '0007', '0006', '0005', '0004']);

    const s2 = await runner().status();
    assert.deepEqual(s2.migrations.slice(0, 4).map((m) => m.state), ['applied', 'applied', 'applied', 'applied']);
    assert.deepEqual(s2.migrations.slice(4, 10).map((m) => m.state), ['pending', 'pending', 'pending', 'pending', 'pending', 'pending']);

    // Re-apply 0004..0009
    const reapplied = await runner().up({ to: '0009' });
    assert.deepEqual(reapplied, ['0004', '0005', '0006', '0007', '0008', '0009']);
    assert.equal((await runner().status()).migrations.slice(0, 10).every((m) => m.state === 'applied'), true);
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
