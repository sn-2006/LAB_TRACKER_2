'use strict';
// Phase 9A against real PostgreSQL (TEST database) through the real HTTP app:
//   migration 0010 (additive, data preserved, reversible), laboratory and subject management, session ->
//   laboratory / subject / teacher association, concurrent laboratories, teacher access across laboratories,
//   student join with several running laboratories (enrolment, explicit choice), per-session heartbeat.
const { test, describe, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { once } = require('events');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { integrationDatabase, poolFor, resetSchema, LATEST_MIGRATION } = require('../../test-support/test-database');
const { MigrationRunner } = require('../../src/db/migration-runner');
const { createApp } = require('../../src/app');
const { parseConfig } = require('../../src/config');

const DB = integrationDatabase();
const SECRET = 'phase9testsecretvalueabcdefghijklmnopqrstuvwxyz012';
const PASSWORD = 'fictional-agent-pw';
const MIN = 60_000;

describe('Phase 9A laboratories and subjects (PostgreSQL + HTTP)', { skip: !DB && 'set LAB_TRACKER_TEST_DATABASE (npm run test:db)' }, () => {
  let pool;
  let server;
  let base;
  let hash;
  const q = async (sql, p) => (await pool.query(sql, p)).rows;
  const teacherToken = (id) => jwt.sign({ teacher_id: id, login_id: `t${id}`, name: `T${id}`, role: 'teacher' }, SECRET,
    { algorithm: 'HS256', expiresIn: '1h', subject: String(id), issuer: 'lab-tracker', audience: 'lab-tracker-api' });
  const call = async (method, p, body, token = teacherToken(1)) => {
    const res = await fetch(base + p, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await res.text();
    return { status: res.status, json: text ? JSON.parse(text) : null };
  };
  const agentLogin = (login_id, extra = {}) => call('POST', '/api/agent/login', { login_id, password: PASSWORD, ...extra }, null);

  before(async () => {
    pool = poolFor(DB);
    hash = await bcrypt.hash(PASSWORD, 10);
    const config = { ...parseConfig({ JWT_SECRET: SECRET, HOST: '127.0.0.1', ACCESS_LOG: 'false' }), sessionsDir: fs.mkdtempSync(path.join(os.tmpdir(), 'labtracker-p9-')) };
    const app = createApp({ pool, config, logger: { info() {}, warn() {}, error() {} } });
    server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    base = `http://127.0.0.1:${server.address().port}`;
  });
  after(async () => {
    if (server) { server.closeAllConnections(); await new Promise((r) => server.close(r)); }
    await resetSchema(pool, DB);
    await pool.end();
  });

  async function seed() {
    await pool.query(`INSERT INTO teachers (teacher_id, teacher_code, login_id, name, password_hash) VALUES
      (1, 'T1', 't1', 'Dr. One', $1), (2, 'T2', 't2', 'Dr. Two', $1)`, [hash]);
    await pool.query(`INSERT INTO lab_sessions (lab_id, lab_name, department, location) VALUES
      (1, 'CSE Lab 1', 'CSE', 'Block A'), (2, 'CSE Lab 2', 'CSE', 'Block B')`);
    await pool.query("SELECT setval('lab_sessions_lab_id_seq', 2)");
    await pool.query(`INSERT INTO subjects (subject_id, subject_code, subject_name) VALUES (1, 'OS', 'Operating Systems'), (2, 'DBMS', 'Database Systems')`);
    await pool.query("SELECT setval('subjects_subject_id_seq', 2)");
    await pool.query(`INSERT INTO students (usn, name, login_id, password_hash) VALUES
      ('1XX24CS001', 'Alice', 'alice', $1), ('1XX24CS002', 'Bob', 'bob', $1), ('1XX24CS003', 'Carol', 'carol', $1)`, [hash]);
  }

  beforeEach(async () => {
    await resetSchema(pool, DB);
    await new MigrationRunner({ pool }).up({ to: LATEST_MIGRATION });
    await seed();
  });

  test('migration 0010 is additive: existing laboratories, occurrences and connections survive; down reverts cleanly', async () => {
    await resetSchema(pool, DB);
    const runner = new MigrationRunner({ pool });
    await runner.up({ to: '0009' });
    await pool.query("INSERT INTO lab_sessions (lab_id, lab_name) VALUES (1, 'OS Lab')");
    await pool.query("INSERT INTO active_lab_sessions (lab_id, start_time, end_time) VALUES (1, NOW() - INTERVAL '2 hours', NOW() - INTERVAL '1 hour')");
    await pool.query("INSERT INTO students (usn, name, login_id) VALUES ('U1', 'U', 'u')");
    await pool.query("INSERT INTO student_lab_sessions (usn, lab_id, login_time, logout_time) VALUES ('U1', 1, NOW() - INTERVAL '2 hours', NOW() - INTERVAL '1 hour')");
    assert.deepEqual(await runner.up({ to: '0010' }), ['0010']);
    const lab = (await q('SELECT lab_name, department, location, in_service, is_active FROM lab_sessions'))[0];
    assert.deepEqual(lab, { lab_name: 'OS Lab', department: null, location: null, in_service: true, is_active: true });
    assert.equal((await q('SELECT count(*)::int AS n FROM active_lab_sessions WHERE subject_id IS NULL'))[0].n, 1);
    assert.equal((await q('SELECT count(*)::int AS n FROM student_lab_sessions'))[0].n, 1);
    assert.deepEqual(await runner.down(), ['0010']);
    assert.equal((await q("SELECT count(*)::int AS n FROM information_schema.tables WHERE table_name IN ('subjects', 'subject_enrollments')"))[0].n, 0);
    assert.equal((await q('SELECT count(*)::int AS n FROM active_lab_sessions'))[0].n, 1);
    assert.equal((await q("SELECT lab_name FROM lab_sessions"))[0].lab_name, 'OS Lab');
  });

  test('laboratory management: list, create, duplicate name 409, update, validation', async () => {
    assert.deepEqual((await call('GET', '/api/laboratories')).json.map((l) => l.lab_name), ['CSE Lab 1', 'CSE Lab 2']);
    const created = await call('POST', '/api/laboratories', { lab_name: 'CSE Lab 3', department: 'CSE', location: 'Block C' });
    assert.equal(created.status, 201);
    assert.deepEqual([created.json.lab_name, created.json.location, created.json.in_service], ['CSE Lab 3', 'Block C', true]);
    assert.deepEqual([(await call('POST', '/api/laboratories', { lab_name: 'cse lab 3' })).status], [409], 'names are unique, case-insensitive');
    assert.equal((await call('POST', '/api/laboratories', { lab_name: '' })).json.code, 'VALIDATION');
    assert.equal((await call('POST', '/api/laboratories', { lab_name: 'x'.repeat(101) })).json.code, 'VALIDATION');
    const upd = await call('PATCH', `/api/laboratories/${created.json.lab_id}`, { location: 'Block D', in_service: false });
    assert.deepEqual([upd.json.location, upd.json.in_service, upd.json.lab_name], ['Block D', false, 'CSE Lab 3']);
    assert.equal((await call('PATCH', '/api/laboratories/999', { location: 'x' })).status, 404);
    assert.deepEqual((await call('GET', '/api/laboratories?active=true')).json.map((l) => l.lab_name), ['CSE Lab 1', 'CSE Lab 2']);
    assert.equal((await call('GET', '/api/laboratories', undefined, null)).status, 401);
  });

  test('subject management and enrolment: create, duplicate code 409, invalid code, enrol, unknown USN refused atomically', async () => {
    const c = await call('POST', '/api/subjects', { subject_code: 'CP', subject_name: 'C Programming' });
    assert.equal(c.status, 201);
    assert.equal((await call('POST', '/api/subjects', { subject_code: 'cp', subject_name: 'Other' })).status, 409);
    assert.equal((await call('POST', '/api/subjects', { subject_code: 'C P!', subject_name: 'X' })).json.code, 'VALIDATION');
    assert.deepEqual((await call('GET', '/api/subjects')).json.map((s) => [s.subject_code, s.enrolled]), [['CP', 0], ['DBMS', 0], ['OS', 0]]);
    const en = await call('PUT', `/api/subjects/${c.json.subject_id}/students`, { usns: ['1XX24CS002', '1XX24CS001', '1XX24CS001'] });
    assert.deepEqual(en.json.map((s) => s.usn), ['1XX24CS001', '1XX24CS002']);
    const bad = await call('PUT', `/api/subjects/${c.json.subject_id}/students`, { usns: ['1XX24CS003', 'NOPE'] });
    assert.deepEqual([bad.status, bad.json.code, bad.json.unknown], [400, 'UNKNOWN_STUDENTS', ['NOPE']]);
    assert.equal((await call('GET', `/api/subjects/${c.json.subject_id}/students`)).json.length, 2, 'unchanged after the refused update');
    assert.equal((await call('PATCH', `/api/subjects/${c.json.subject_id}`, { is_active: false })).json.is_active, false);
    assert.equal((await call('GET', '/api/subjects/999/students')).status, 404);
  });

  test('sessions are associated with laboratory, subject and teacher; history shows them with duration', async () => {
    const s = await call('POST', '/api/start-lab', { duration: 90, lab_id: 2, subject_id: 2 });
    assert.equal(s.status, 200);
    assert.deepEqual([s.json.session.lab_id, s.json.session.subject_id, s.json.session.created_by], [2, 2, 1]);
    const [h] = (await call('GET', '/api/labs')).json;
    assert.deepEqual([h.lab_name, h.subject_code, h.subject_name, h.created_by_name, h.duration_minutes, h.state],
      ['CSE Lab 2', 'DBMS', 'Database Systems', 'Dr. One', 90, 'active']);
    assert.equal((await call('GET', '/api/labs?lab_id=1')).json.length, 0, 'filtered by laboratory');
    const detail = (await call('GET', `/api/labs/${s.json.session.lab_session_id}`)).json.session;
    assert.deepEqual([detail.lab_name, detail.subject_name, detail.teacher_name], ['CSE Lab 2', 'Database Systems', 'Dr. One']);
    await pool.query('UPDATE lab_sessions SET in_service = FALSE WHERE lab_id = 1');
    assert.equal((await call('POST', '/api/start-lab', { duration: 30, lab_id: 1, subject_id: 1 }, teacherToken(2))).json.code, 'LAB_NOT_IN_SERVICE');
    assert.equal((await call('POST', '/api/start-lab', { duration: 30, lab_id: 9, subject_id: 1 }, teacherToken(2))).json.code, 'LAB_NOT_FOUND');
    assert.equal((await call('POST', '/api/start-lab', { duration: 30, lab_id: 2 }, teacherToken(2))).json.code, 'VALIDATION');
  });

  test('concurrency: different laboratories run at once; same laboratory or same teacher overlap is 409; teachers may use any laboratory', async () => {
    const a = await call('POST', '/api/start-lab', { duration: 60, lab_id: 1, subject_id: 1 }, teacherToken(1));
    const b = await call('POST', '/api/start-lab', { duration: 60, lab_id: 2, subject_id: 2 }, teacherToken(2));
    assert.deepEqual([a.status, b.status, a.json.status, b.json.status], [200, 200, 'active', 'active']);
    const sameLab = await call('POST', '/api/start-lab', { duration: 30, lab_id: 1, subject_id: 2, scheduled_start: new Date(Date.now() + 10 * MIN).toISOString() }, teacherToken(2));
    assert.deepEqual([sameLab.status, sameLab.json.code], [409, 'OVERLAP']);
    assert.match(sameLab.json.error, /laboratory/);
    await pool.query("INSERT INTO lab_sessions (lab_id, lab_name) VALUES (3, 'CSE Lab 3')");
    const sameTeacher = await call('POST', '/api/start-lab', { duration: 30, lab_id: 3, subject_id: 1 }, teacherToken(1));
    assert.deepEqual([sameTeacher.status, sameTeacher.json.code], [409, 'OVERLAP']);
    assert.match(sameTeacher.json.error, /You already have/);
    const live = (await call('GET', '/api/lab-sessions/live')).json;
    assert.deepEqual(live.map((l) => [l.lab_name, l.teacher_name, l.running]), [['CSE Lab 1', 'Dr. One', true], ['CSE Lab 2', 'Dr. Two', true]]);
    // Default end target = the calling teacher's own session; the other laboratory keeps running.
    const end = await call('POST', '/api/end-lab', {}, teacherToken(2));
    assert.equal(end.json.session.lab_id, 2);
    assert.deepEqual((await call('GET', '/api/lab-sessions/live')).json.map((l) => l.lab_name), ['CSE Lab 1']);
    // Teachers may end a session in any laboratory explicitly.
    assert.equal((await call('POST', '/api/end-lab', { lab_session_id: a.json.session.lab_session_id }, teacherToken(2))).status, 200);
  });

  test('student join with several running laboratories: enrolment decides; else choice required; lab_id chooses; heartbeat is per session', async () => {
    const a = (await call('POST', '/api/start-lab', { duration: 60, lab_id: 1, subject_id: 1 }, teacherToken(1))).json.session;
    const b = (await call('POST', '/api/start-lab', { duration: 60, lab_id: 2, subject_id: 2 }, teacherToken(2))).json.session;
    // Both subjects open (no enrolment): Alice must choose.
    const choice = await agentLogin('alice');
    assert.deepEqual([choice.status, choice.json.code], [409, 'LAB_CHOICE_REQUIRED']);
    assert.deepEqual(choice.json.choices.map((c) => [c.lab_id, c.lab_name, c.subject_code]), [[1, 'CSE Lab 1', 'OS'], [2, 'CSE Lab 2', 'DBMS']]);
    const chosen = await agentLogin('alice', { lab_id: 2 });
    assert.deepEqual([chosen.status, chosen.json.lab.lab_session_id, chosen.json.lab.lab_name], [200, b.lab_session_id, 'CSE Lab 2']);
    // Reconnect without lab_id: the session already joined is preferred.
    assert.equal((await agentLogin('alice')).json.lab.lab_session_id, b.lab_session_id);
    // Enrolment: OS has Bob and Carol enrolled, DBMS only Carol.
    await call('PUT', '/api/subjects/1/students', { usns: ['1XX24CS002', '1XX24CS003'] });
    await call('PUT', '/api/subjects/2/students', { usns: ['1XX24CS003'] });
    const bob = await agentLogin('bob');
    assert.equal(bob.json.lab.lab_session_id, a.lab_session_id, 'only OS expects Bob');
    assert.deepEqual([(await agentLogin('bob', { lab_id: 2 })).status], [403], 'Bob is not in the DBMS cohort');
    // Heartbeat of Bob stays active although the other laboratory ends.
    await call('POST', '/api/end-lab', { lab_session_id: b.lab_session_id }, teacherToken(2));
    const st = await call('GET', '/api/agent/status', undefined, bob.json.token);
    assert.deepEqual([st.status, st.json.state], [200, 'active']);
    // No running laboratory at all -> 403 NO_ACTIVE_LAB (unchanged).
    await call('POST', '/api/end-lab', { lab_session_id: a.lab_session_id });
    assert.equal((await agentLogin('carol')).json.code, 'NO_ACTIVE_LAB');
  });
});
