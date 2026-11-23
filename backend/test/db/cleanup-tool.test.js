'use strict';
const { LATEST_MIGRATION } = require('../../test-support/test-database');
// Phase 8 (8.8): legacy data cleanup tool (FR-AD-07) on a TEST database.
// Skipped unless LAB_TRACKER_TEST_DATABASE is set (npm run test:db).
const { test, describe, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { spawnSync } = require('child_process');
const { integrationDatabase, poolFor, resetSchema, childEnv } = require('../../test-support/test-database');
const { MigrationRunner } = require('../../src/db/migration-runner');

const DB = integrationDatabase();
const TOOL = path.join(__dirname, '..', '..', 'scripts', 'cleanup-legacy-data.js');

describe('cleanup-legacy-data (PostgreSQL)', { skip: !DB && 'set LAB_TRACKER_TEST_DATABASE (npm run test:db)' }, () => {
  let pool;
  const q = async (sql, p) => (await pool.query(sql, p)).rows;
  const run = (...args) => spawnSync(process.execPath, [TOOL, ...args], { env: childEnv(DB), encoding: 'utf8' });

  before(() => { pool = poolFor(DB); });
  after(async () => { await resetSchema(pool, DB); await pool.end(); });
  beforeEach(async () => {
    await resetSchema(pool, DB);
    await new MigrationRunner({ pool }).up({ to: LATEST_MIGRATION });
    await pool.query("INSERT INTO lab_sessions (lab_id) VALUES (1)");
    await pool.query("INSERT INTO students (usn, login_id) VALUES ('U1','a'), ('U2','b'), ('U3','c')");
  });

  test('dry run is read-only; --apply closes only stale legacy sessions', async () => {
    // a ghost legacy session from yesterday, an agent connection, and a legacy session inside the running lab
    await pool.query("INSERT INTO student_lab_sessions (usn, lab_id, login_time) VALUES ('U1', 1, NOW() - interval '1 day')");
    const [{ lab_session_id: lab }] = await q("INSERT INTO active_lab_sessions (lab_id, start_time, end_time) VALUES (1, NOW() - interval '10 minutes', NOW() + interval '50 minutes') RETURNING lab_session_id");
    const [{ participation_id: p }] = await q("INSERT INTO lab_participations (lab_session_id, usn, first_joined_at, last_seen_at) VALUES ($1, 'U2', NOW(), NOW()) RETURNING participation_id", [lab]);
    await pool.query("INSERT INTO student_lab_sessions (usn, lab_id, login_time, participation_id, last_seen_at) VALUES ('U2', 1, NOW(), $1, NOW())", [p]);
    await pool.query("INSERT INTO student_lab_sessions (usn, lab_id, login_time) VALUES ('U3', 1, NOW() - interval '5 minutes')");

    const before = await q('SELECT * FROM student_lab_sessions ORDER BY student_lab_id');
    const dry = run('--database', DB);
    assert.equal(dry.status, 0, dry.stderr);
    assert.match(dry.stdout, /stale open legacy sessions \(closed by --apply\) \.+ 1/);
    assert.deepEqual(await q('SELECT * FROM student_lab_sessions ORDER BY student_lab_id'), before, 'dry run changes nothing');

    const apply = run('--database', DB, '--apply', '--yes');
    assert.equal(apply.status, 0, apply.stderr);
    assert.match(apply.stdout, /Closed stale legacy sessions: 1/);
    const rows = await q('SELECT usn, logout_time, login_time, close_reason FROM student_lab_sessions ORDER BY usn');
    assert.equal(rows[0].close_reason, 'LAB_ENDED');
    assert.equal(rows[0].logout_time.getTime(), rows[0].login_time.getTime(), 'zero length: adds no attendance');
    assert.equal(rows[1].logout_time, null, 'agent connection untouched');
    assert.equal(rows[2].logout_time, null, 'legacy session inside the running lab untouched');
    assert.match(run('--database', DB, '--apply', '--yes').stdout, /Closed stale legacy sessions: 0/, 'idempotent');
  });

  test('guards: --yes needed; non-test database needs --backup-verified (refused before connecting)', () => {
    assert.equal(run('--database', DB, '--apply').status, 2);
    const live = run('--database', 'lab_tracker', '--apply', '--yes');
    assert.equal(live.status, 2);
    assert.match(live.stderr, /--backup-verified/);
    assert.ok(!/Target database/.test(live.stdout));
  });

  test('refuses to run before migration 0006', async () => {
    await resetSchema(pool, DB);
    await new MigrationRunner({ pool }).up({ to: '0002' });
    const r = run('--database', DB);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /apply migration 0006 first/);
  });
});
