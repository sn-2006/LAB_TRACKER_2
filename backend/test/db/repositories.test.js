'use strict';
const { LATEST_MIGRATION } = require('../../test-support/test-database');
// P4-3/P4-4 SQL verified against real PostgreSQL (TEST database): the parameterised start-lab insert
// and the legacy session lookup. Skipped unless LAB_TRACKER_TEST_DATABASE is set (npm run test:db).
const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { integrationDatabase, poolFor, resetSchema } = require('../../test-support/test-database');
const { MigrationRunner } = require('../../src/db/migration-runner');
const { LabSessionRepository } = require('../../src/repositories/lab-session.repository');
const { StudentSessionRepository } = require('../../src/repositories/student-session.repository');

const DB = integrationDatabase();

describe('repository SQL (PostgreSQL)', { skip: !DB && 'set LAB_TRACKER_TEST_DATABASE (npm run test:db)' }, () => {
  let pool;
  before(async () => {
    pool = poolFor(DB);
    await resetSchema(pool, DB);
    await new MigrationRunner({ pool }).up({ to: LATEST_MIGRATION }); // Phase 8: inserts write created_by (0004)
    await pool.query("INSERT INTO lab_sessions (lab_id, lab_name) VALUES (1, 'Demo lab')");
  });
  after(async () => { await resetSchema(pool, DB); await pool.end(); });

  test('insertOccurrence: start now (NULL parameter) -> start = transaction time, end = start + duration', async () => {
    const repo = new LabSessionRepository({ pool });
    const row = await repo.insertOccurrence({ scheduledStart: null, duration: 45 });
    assert.equal(row.end_time - row.start_time, 45 * 60 * 1000);
    assert.ok(Math.abs(Date.now() - row.start_time.getTime()) < 60 * 1000);
  });

  test('insertOccurrence: scheduled start travels as a parameter and is stored as the same instant', async () => {
    const repo = new LabSessionRepository({ pool });
    const row = await repo.insertOccurrence({ scheduledStart: new Date('2099-01-01T10:00:00.000Z'), duration: 30 });
    // Columns are TIMESTAMP (no zone): the value is stored in the server time zone, as before P4-3.
    const check = await pool.query(
      "SELECT start_time = ('2099-01-01T10:00:00Z'::timestamptz)::timestamp AS same, end_time - start_time AS len FROM active_lab_sessions WHERE lab_session_id = $1",
      [row.lab_session_id]);
    assert.equal(check.rows[0].same, true);
    assert.equal(check.rows[0].len.minutes, 30);
  });

  test('findSessionState: null / open / closed', async () => {
    await pool.query("INSERT INTO students (usn, login_id) VALUES ('U1', 's1')");
    const repo = new StudentSessionRepository({ pool });
    const id = await repo.insertSession('U1');
    assert.equal(await repo.findSessionState(999999), null);
    assert.deepEqual(await repo.findSessionState(id), { open: true });
    await repo.closeSession(id);
    assert.deepEqual(await repo.findSessionState(id), { open: false });
  });
});
