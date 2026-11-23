'use strict';
const { LATEST_MIGRATION } = require('../../test-support/test-database');
// Integration tests for ParticipationRepository against PostgreSQL (TEST database).
// Tests change groups D & E: lab_participations and student_lab_sessions (FR-PC-01..13, COR C1).
const { test, describe, before, after } = require('node:test');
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
const { BcryptPasswordHasher } = require('../../src/security/password-hasher');

const DB = integrationDatabase();

describe('participation repository and service (PostgreSQL)', { skip: !DB && 'set LAB_TRACKER_TEST_DATABASE (npm run test:db)' }, () => {
  let pool;
  let partRepo;
  let studentRepo;
  let labSessionRepo;
  let partService;
  let testLabSessionId;
  const hash = bcrypt.hashSync('student_secret1', 10);

  before(async () => {
    pool = poolFor(DB);
    await resetSchema(pool, DB);
    await new MigrationRunner({ pool }).up({ to: LATEST_MIGRATION });

    partRepo = new ParticipationRepository({ pool });
    studentRepo = new StudentRepository({ pool });
    labSessionRepo = new LabSessionRepository({ pool });

    const tokenService = new TokenService({ secret: 'dbtestsecretkey1234567890abcdefghijklmnopqrstuvwxyz' });
    const passwordHasher = new BcryptPasswordHasher({ cost: 10 });
    const authService = new AuthService({ teacherRepo: null, studentRepo, tokenService, passwordHasher });
    partService = new ParticipationService({
      authService,
      labSessionRepo,
      participationRepo: partRepo,
      tokenService,
      config: { reconnectGraceSeconds: 300, heartbeatStaleSeconds: 30, labEndingWarningSeconds: 120 },
    });

    // Seed master data
    await pool.query(
      "INSERT INTO teachers (teacher_id, teacher_code, login_id, name, email, password_hash) VALUES (1, 'T01', 'teacher1', 'Prof Smith', 't@clg.edu', $1)",
      [hash]
    );
    await pool.query("INSERT INTO lab_sessions (lab_id, lab_name, teacher_id) VALUES (1, 'OS Lab', 1)");
    await pool.query(`
      INSERT INTO students (usn, name, login_id, clg_email, password_hash, is_active)
      VALUES
        ('1XX24CS001', 'Alice', 'alice', 'alice@clg.edu', $1, TRUE),
        ('1XX24CS002', 'Bob', 'bob', 'bob@clg.edu', $1, TRUE),
        ('1XX24CS003', 'Charlie', 'charlie', 'charlie@clg.edu', $1, FALSE),
        ('1XX24CS004', 'David', 'david', 'david@clg.edu', $1, TRUE),
        ('1XX24CS005', 'Eva', 'eva', 'eva@clg.edu', $1, TRUE),
        ('1XX24CS006', 'Frank', 'frank', 'frank@clg.edu', $1, TRUE);
    `, [hash]);

    const occ = await pool.query(`
      INSERT INTO active_lab_sessions (lab_id, start_time, end_time, is_active)
      VALUES (1, NOW() - INTERVAL '30 minutes', NOW() + INTERVAL '90 minutes', TRUE)
      RETURNING lab_session_id;
    `);
    testLabSessionId = occ.rows[0].lab_session_id;
  });

  after(async () => {
    await resetSchema(pool, DB);
    await pool.end();
  });

  test('findOrCreate: creates participation on first join, reuses it on reconnect (resumed=true)', async () => {
    const t1 = new Date(Date.now() - 20 * 60 * 1000);
    const first = await partRepo.findOrCreate({ labSessionId: testLabSessionId, usn: '1XX24CS001', now: t1 });
    assert.equal(first.resumed, false);
    assert.ok(first.participation.participation_id > 0);

    const t2 = new Date(Date.now() - 15 * 60 * 1000);
    const second = await partRepo.findOrCreate({ labSessionId: testLabSessionId, usn: '1XX24CS001', now: t2 });
    assert.equal(second.resumed, true);
    assert.equal(second.participation.participation_id, first.participation.participation_id);
    assert.equal(new Date(second.participation.last_seen_at).getTime(), t2.getTime());
  });

  test('insertConnection and closeOpenConnectionsOf (superseding earlier connections)', async () => {
    const t1 = new Date(Date.now() - 20 * 60 * 1000);
    const part = await partRepo.findOrCreate({ labSessionId: testLabSessionId, usn: '1XX24CS002', now: t1 });
    const conn1 = await partRepo.insertConnection({
      participationId: part.participation.participation_id,
      usn: '1XX24CS002',
      labId: 1,
      clientInfo: { platform: 'linux', hostname: 'lab-02', agent_version: '1.0.0' },
      now: t1,
    });
    assert.ok(conn1.student_lab_id > 0);
    assert.equal(conn1.logout_time, null);

    // Reconnection supersedes conn1
    const t2 = new Date(Date.now() - 10 * 60 * 1000);
    const closedCount = await partRepo.closeOpenConnectionsOf('1XX24CS002', 'SUPERSEDED', t2);
    assert.equal(closedCount, 1);

    const state1 = await partRepo.findConnectionState(conn1.student_lab_id);
    assert.equal(state1.isOpen, false);
    assert.equal(state1.closeReason, 'SUPERSEDED');

    // conn2 inserted successfully
    const conn2 = await partRepo.insertConnection({
      participationId: part.participation.participation_id,
      usn: '1XX24CS002',
      labId: 1,
      clientInfo: { platform: 'linux', hostname: 'lab-02', agent_version: '1.0.0' },
      now: t2,
    });
    assert.ok(conn2.student_lab_id > conn1.student_lab_id);
    assert.equal(conn2.logout_time, null);
  });

  test('partial unique index prevents duplicate open connections for the same student', async () => {
    // Bob (1XX24CS002) already has conn2 open from previous test
    const part = await partRepo.findOrCreate({ labSessionId: testLabSessionId, usn: '1XX24CS002', now: new Date() });

    await assert.rejects(
      async () => {
        await pool.query(`
          INSERT INTO student_lab_sessions (participation_id, usn, lab_id, login_time, last_seen_at)
          VALUES ($1, '1XX24CS002', 1, NOW(), NOW());
        `, [part.participation.participation_id]);
      },
      (err) => err.code === '23505' // unique_violation: student_lab_sessions_one_open_per_student
    );
  });

  test('touchConnection: updates last_seen_at; returns null for closed connections', async () => {
    const t1 = new Date(Date.now() - 20 * 60 * 1000);
    const part = await partRepo.findOrCreate({ labSessionId: testLabSessionId, usn: '1XX24CS004', now: t1 });

    const conn = await partRepo.insertConnection({
      participationId: part.participation.participation_id,
      usn: '1XX24CS004',
      now: t1,
    });

    const t2 = new Date(Date.now() - 15 * 60 * 1000);
    const touched = await partRepo.touchConnection(conn.student_lab_id, t2);
    assert.ok(touched);
    assert.equal(new Date(touched.last_seen_at).getTime(), t2.getTime());

    // Close connection
    const t3 = new Date(Date.now() - 10 * 60 * 1000);
    await partRepo.closeConnection(conn.student_lab_id, 'STUDENT_EXIT', t3);

    // Touching a closed connection returns null
    const t4 = new Date(Date.now() - 5 * 60 * 1000);
    const touchClosed = await partRepo.touchConnection(conn.student_lab_id, t4);
    assert.equal(touchClosed, null);
  });

  test('closeStaleBefore: sets logout_time to last_seen_at and close_reason to HEARTBEAT_TIMEOUT', async () => {
    const t1 = new Date(Date.now() - 40 * 60 * 1000);
    const part = await partRepo.findOrCreate({ labSessionId: testLabSessionId, usn: '1XX24CS005', now: t1 });

    const conn = await partRepo.insertConnection({
      participationId: part.participation.participation_id,
      usn: '1XX24CS005',
      now: t1,
    });
    // Touched at 30 mins ago
    const t2 = new Date(Date.now() - 30 * 60 * 1000);
    await partRepo.touchConnection(conn.student_lab_id, t2);

    // Cutoff at 20 mins ago -> conn last seen at 30 mins ago is stale
    const cutoff = new Date(Date.now() - 20 * 60 * 1000);
    const closed = await partRepo.closeStaleBefore(cutoff);
    assert.ok(closed >= 1);

    const state = await partRepo.findConnectionState(conn.student_lab_id);
    assert.equal(state.isOpen, false);
    assert.equal(state.closeReason, 'HEARTBEAT_TIMEOUT');
    assert.equal(new Date(state.logoutTime).toISOString(), t2.toISOString());
  });

  test('ParticipationService end-to-end join, heartbeat, and logout against PostgreSQL', async () => {
    // 1. Join lab
    const joinRes = await partService.joinLab({
      loginId: 'frank',
      password: 'student_secret1',
      clientInfo: { platform: 'darwin', hostname: 'frank-mac', shell: 'zsh', agent_version: '1.2.0' },
      now: new Date(),
    });

    assert.ok(joinRes.token);
    assert.ok(joinRes.connection_id > 0);
    assert.ok(joinRes.participation_id > 0);

    const claims = {
      connection_id: joinRes.connection_id,
      participation_id: joinRes.participation_id,
      lab_session_id: testLabSessionId,
      sub: '1XX24CS006',
      role: 'student',
    };

    // 2. Heartbeat
    const hb = await partService.heartbeat({ claims, now: new Date() });
    assert.equal(hb.state, 'active');

    // 3. Logout
    await partService.leave({ claims, reason: 'STUDENT_EXIT', now: new Date() });

    // 4. Heartbeat after logout fails with REVOKED
    await assert.rejects(
      async () => partService.heartbeat({ claims, now: new Date() }),
      (err) => err.code === 'REVOKED'
    );
  });

  test('Teacher view of student connection history', async () => {
    const history = await partRepo.listConnectionsByStudent('1XX24CS002');
    assert.ok(Array.isArray(history));
    assert.ok(history.length >= 2, 'Bob had conn1 and conn2');
    assert.equal(history[0].usn, '1XX24CS002');
  });

  test('listActiveParticipants returns connected students with connection_state', async () => {
    const active = await partRepo.listActiveParticipants(new Date(), 30);
    assert.ok(Array.isArray(active));
    // Frank logged out, but Bob has conn2 open
    const bob = active.find((p) => p.usn === '1XX24CS002');
    assert.ok(bob);
    assert.equal(bob.name, 'Bob');
    assert.ok(['ACTIVE', 'STALE'].includes(bob.connection_state));
  });
});
