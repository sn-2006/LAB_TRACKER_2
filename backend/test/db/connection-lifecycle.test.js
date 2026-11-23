'use strict';
const { LATEST_MIGRATION } = require('../../test-support/test-database');
// Phase 6 completion: connection lifecycle against real PostgreSQL (TEST database only).
//   reconnection within grace, heartbeat-time expiry beyond grace, supersede + token invalidation,
//   concurrent logins, expiry run (stale + ended lab), legacy sessions untouched, teacher view.
// Skipped unless LAB_TRACKER_TEST_DATABASE is set (npm run test:db).
const { test, describe, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const bcrypt = require('bcryptjs');
const { integrationDatabase, poolFor, resetSchema } = require('../../test-support/test-database');
const { MigrationRunner } = require('../../src/db/migration-runner');
const { ParticipationRepository } = require('../../src/repositories/participation.repository');
const { StudentRepository } = require('../../src/repositories/student.repository');
const { LabSessionRepository } = require('../../src/repositories/lab-session.repository');
const { AuthService } = require('../../src/services/auth.service');
const { TokenService } = require('../../src/services/token.service');
const { ParticipationService } = require('../../src/services/participation.service');
const { ExpiryService } = require('../../src/services/expiry.service');
const { BcryptPasswordHasher } = require('../../src/security/password-hasher');
const { createRequireStudentAuth } = require('../../src/middleware/require-auth');

const DB = integrationDatabase();
const PASSWORD = 'fictional-student-pw';
const GRACE = 300;
const SECRET = 'lifecycletestsecretabcdefghijklmnopqrstuvwxyz0123';

describe('connection lifecycle (PostgreSQL)', { skip: !DB && 'set LAB_TRACKER_TEST_DATABASE (npm run test:db)' }, () => {
  let pool;
  let repo;
  let service;
  let tokens;
  let expiry;
  let labId;
  const config = { reconnectGraceSeconds: GRACE, heartbeatStaleSeconds: 30, labEndingWarningSeconds: 120 };
  const q = async (sql, p) => (await pool.query(sql, p)).rows;
  const conn = async (id) => (await q('SELECT * FROM student_lab_sessions WHERE student_lab_id = $1', [id]))[0];
  const at = (ms) => new Date(Date.now() + ms);
  const join = (loginId, now) => service.joinLab({ loginId, password: PASSWORD, clientInfo: { platform: 'linux' }, now });
  const silentLogger = { info() {}, warn() {}, error() {} };

  before(async () => {
    pool = poolFor(DB);
    await resetSchema(pool, DB);
    await new MigrationRunner({ pool }).up({ to: LATEST_MIGRATION });
    repo = new ParticipationRepository({ pool });
    tokens = new TokenService({ secret: SECRET });
    const auth = new AuthService({ teacherRepo: null, studentRepo: new StudentRepository({ pool }), tokenService: tokens, passwordHasher: new BcryptPasswordHasher({ cost: 10 }) });
    service = new ParticipationService({ authService: auth, labSessionRepo: new LabSessionRepository({ pool }), participationRepo: repo, tokenService: tokens, config });
    expiry = new ExpiryService({ participationRepo: repo, config, logger: silentLogger });
  });
  after(async () => { await resetSchema(pool, DB); await pool.end(); });

  beforeEach(async () => {
    await pool.query('TRUNCATE student_lab_sessions, lab_participations, active_lab_sessions, lab_sessions, students RESTART IDENTITY CASCADE');
    const hash = await bcrypt.hash(PASSWORD, 10);
    await pool.query("INSERT INTO lab_sessions (lab_id, lab_name) VALUES (1, 'OS Lab')");
    await pool.query(`INSERT INTO students (usn, name, login_id, password_hash) VALUES
      ('1XX24CS001', 'Alice', 'alice', $1), ('1XX24CS002', 'Bob', 'bob', $1), ('1XX24CS003', 'Legacy', 'legacy', $1)`, [hash]);
    labId = (await q(`INSERT INTO active_lab_sessions (lab_id, start_time, end_time, is_active)
      VALUES (1, NOW() - INTERVAL '30 minutes', NOW() + INTERVAL '90 minutes', TRUE) RETURNING lab_session_id`))[0].lab_session_id;
  });

  test('connection times are stored as the real instant (TIMESTAMP columns, server time zone)', async () => {
    const t0 = new Date();
    const j = await join('alice', t0);
    const c = await conn(j.connection_id);
    assert.ok(Math.abs(c.login_time.getTime() - t0.getTime()) < 1000, `login_time shifted by ${(c.login_time - t0) / 60000} min`);
    // Same convention as rows written by the legacy code with NOW().
    const legacy = (await q("INSERT INTO student_lab_sessions (usn, lab_id, login_time) VALUES ('1XX24CS003', 1, NOW()) RETURNING login_time"))[0];
    assert.ok(Math.abs(legacy.login_time.getTime() - c.login_time.getTime()) < 5000);
    const t1 = new Date(t0.getTime() + 1000);
    await service.leave({ claims: { connection_id: j.connection_id }, now: t1 });
    assert.equal((await conn(j.connection_id)).logout_time.getTime(), t1.getTime());
    const second = await join('alice', at(5000));
    const third = await join('alice', at(6000));
    assert.ok(Math.abs((await conn(second.connection_id)).logout_time.getTime() - at(6000).getTime()) < 1000, 'superseded time');
    assert.ok(third.connection_id);
  });

  test('stale within grace: a heartbeat revives the SAME connection (FR-PC-07)', async () => {
    const j = await join('alice', at(0));
    const s = await service.heartbeat({ claims: { connection_id: j.connection_id, lab_session_id: labId }, now: at((GRACE - 1) * 1000) });
    assert.equal(s.state, 'active');
    const c = await conn(j.connection_id);
    assert.equal(c.logout_time, null);
    assert.equal((await q('SELECT count(*)::int AS n FROM student_lab_sessions'))[0].n, 1);
  });

  test('beyond grace: the heartbeat closes the connection at last-seen time (HEARTBEAT_TIMEOUT); participation stays open', async () => {
    const t0 = at(0);
    const j = await join('alice', t0);
    await assert.rejects(
      service.heartbeat({ claims: { connection_id: j.connection_id, lab_session_id: labId }, now: at((GRACE + 1) * 1000) }),
      (e) => e.code === 'REVOKED' && e.extraBody.close_reason === 'heartbeat_timeout');
    const c = await conn(j.connection_id);
    assert.equal(c.close_reason, 'HEARTBEAT_TIMEOUT');
    assert.equal(c.logout_time.getTime(), c.last_seen_at.getTime(), 'logout_time = last seen (FR-PC-08)');
    assert.equal((await q('SELECT closed_at FROM lab_participations'))[0].closed_at, null, 'FR-PC-09');
    const again = await join('alice', at((GRACE + 2) * 1000));
    assert.equal(again.resumed, true);
    assert.equal(again.participation_id, j.participation_id);
  });

  test('re-login supersedes the old connection; the old token is rejected as REVOKED (superseded), the new one works', async () => {
    const first = await join('alice', at(0));
    const second = await join('alice', at(5000));
    assert.equal(second.resumed, true);
    assert.equal((await conn(first.connection_id)).close_reason, 'SUPERSEDED');
    const mw = createRequireStudentAuth(tokens, repo);
    const run = (token) => new Promise((resolve) => {
      const req = { headers: { authorization: `Bearer ${token}` } };
      mw(req, {}, (err) => resolve(err || req.user));
    });
    const oldResult = await run(first.token);
    assert.equal(oldResult.code, 'REVOKED');
    assert.equal(oldResult.extraBody.close_reason, 'superseded');
    const newResult = await run(second.token);
    assert.equal(newResult.connection_id, second.connection_id);
    assert.equal(newResult.role, 'student');
  });

  test('concurrent logins of one student: no error, exactly one open connection, one participation', async () => {
    const results = await Promise.all([join('alice', at(0)), join('alice', at(0)), join('alice', at(0))]);
    assert.equal(results.length, 3);
    const open = await q("SELECT count(*)::int AS n FROM student_lab_sessions WHERE usn = '1XX24CS001' AND logout_time IS NULL");
    assert.equal(open[0].n, 1);
    assert.equal((await q('SELECT count(*)::int AS n FROM lab_participations'))[0].n, 1);
  });

  test('logout closes with STUDENT_EXIT (accepted by the CHECK constraint) and revokes the token', async () => {
    const j = await join('bob', at(0));
    await service.leave({ claims: { connection_id: j.connection_id }, now: at(1000) });
    assert.equal((await conn(j.connection_id)).close_reason, 'STUDENT_EXIT');
    assert.equal((await repo.findConnectionState(j.connection_id)).isOpen, false);
  });

  test('student token expires at lab end + grace', async () => {
    const j = await join('alice', at(0));
    const claims = tokens.verify(j.token);
    const end = (await q('SELECT end_time FROM active_lab_sessions WHERE lab_session_id = $1', [labId]))[0].end_time;
    assert.equal(claims.exp, Math.floor(end.getTime() / 1000) + GRACE);
    assert.equal(claims.lab_session_id, labId);
    assert.equal(claims.connection_id, j.connection_id);
  });

  test('expiry run: closes silent agent connections, leaves legacy sessions and fresh connections alone', async () => {
    const a = await join('alice', at(-(GRACE + 60) * 1000)); // silent for grace + 60 s
    const b = await join('bob', at(0));
    await pool.query("INSERT INTO student_lab_sessions (usn, lab_id, login_time) VALUES ('1XX24CS003', 1, NOW() - INTERVAL '2 hours')");
    const report = await expiry.runOnce(at(0));
    assert.equal(report.closedStale, 1);
    assert.equal((await conn(a.connection_id)).close_reason, 'HEARTBEAT_TIMEOUT');
    assert.equal((await conn(b.connection_id)).logout_time, null);
    const legacy = await q("SELECT logout_time FROM student_lab_sessions WHERE usn = '1XX24CS003'");
    assert.equal(legacy[0].logout_time, null, 'legacy flat-file session untouched');
    assert.equal((await expiry.runOnce(at(0))).closedStale, 0, 'idempotent');
  });

  test('expiry run: a lab that has ended has its connections and participations closed at its end time (LAB_ENDED)', async () => {
    const a = await join('alice', at(-20000));
    const b = await join('bob', at(-20000));
    await service.leave({ claims: { connection_id: b.connection_id }, now: at(-15000) }); // closed already; participation open
    const end = new Date(Date.now() - 1000);
    await pool.query('UPDATE active_lab_sessions SET end_time = $1 WHERE lab_session_id = $2', [end, labId]);
    const report = await expiry.runOnce(at(0));
    assert.deepEqual([report.endedSessions, report.closedByLabEnd], [1, 1]);
    const c = await conn(a.connection_id);
    assert.equal(c.close_reason, 'LAB_ENDED');
    assert.equal(c.logout_time.getTime(), end.getTime());
    assert.equal((await conn(b.connection_id)).close_reason, 'STUDENT_EXIT', 'earlier reason kept');
    const parts = await q('SELECT closed_at FROM lab_participations');
    assert.ok(parts.every((p) => p.closed_at && p.closed_at.getTime() === end.getTime()));
    const again = await expiry.runOnce(at(0));
    assert.deepEqual([again.endedSessions, again.closedByLabEnd], [0, 0], 'ended lab no longer selected');
    // The heartbeat of the closed connection is revoked with the reason.
    await assert.rejects(service.heartbeat({ claims: { connection_id: a.connection_id, lab_session_id: labId }, now: at(2000) }),
      (e) => e.code === 'REVOKED' && e.extraBody.close_reason === 'lab_ended');
  });

  test('expiry run: an end time before a join (app/database clock skew) is clamped, the run does not fail', async () => {
    const j = await join('alice', at(0));
    await pool.query("UPDATE active_lab_sessions SET end_time = NOW() - INTERVAL '2 seconds' WHERE lab_session_id = $1", [labId]);
    const report = await expiry.runOnce(at(1000));
    assert.equal(report.closedByLabEnd, 1);
    const c = await conn(j.connection_id);
    const p = (await q('SELECT first_joined_at, closed_at FROM lab_participations'))[0];
    assert.equal(c.close_reason, 'LAB_ENDED');
    assert.ok(c.logout_time.getTime() >= c.login_time.getTime());
    assert.equal(p.closed_at.getTime(), p.first_joined_at.getTime());
  });

  test('expiry run ignores cancelled labs and labs still running', async () => {
    await join('alice', at(0));
    await pool.query('UPDATE active_lab_sessions SET end_time = NOW() - INTERVAL \'1 minute\', cancelled_at = NOW() WHERE lab_session_id = $1', [labId]);
    assert.equal((await expiry.runOnce(at(0))).endedSessions, 0);
  });

  test('teacher view: one row per connected agent student with ACTIVE/STALE, legacy sessions excluded', async () => {
    await join('alice', at(-60 * 1000));
    await join('bob', at(0));
    await pool.query("INSERT INTO student_lab_sessions (usn, lab_id, login_time) VALUES ('1XX24CS003', 1, NOW())");
    const rows = await repo.listActiveParticipants(at(0), 30);
    assert.deepEqual(rows.map((r) => [r.usn, r.connection_state, r.lab_session_id]), [['1XX24CS001', 'STALE', labId], ['1XX24CS002', 'ACTIVE', labId]]);
  });
});
