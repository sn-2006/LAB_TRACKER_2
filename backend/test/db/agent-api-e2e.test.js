'use strict';
const { LATEST_MIGRATION } = require('../../test-support/test-database');
// Phase 6 end-to-end over HTTP: the real app (createApp) with a real pg pool on the TEST database,
// listening on 127.0.0.1 only, with a controllable clock. Covers the agent lifecycle as seen by an agent
// and a teacher: login, heartbeat, Wi-Fi loss within grace, re-login (supersede, old token revoked),
// silence beyond grace, logout, lab end via the expiry run, and the teacher views.
// Skipped unless LAB_TRACKER_TEST_DATABASE is set (npm run test:db).
const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('events');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { integrationDatabase, poolFor, resetSchema } = require('../../test-support/test-database');
const { MigrationRunner } = require('../../src/db/migration-runner');
const { createApp } = require('../../src/app');
const { parseConfig } = require('../../src/config');

const DB = integrationDatabase();
const SECRET = 'e2etestsecretvalueabcdefghijklmnopqrstuvwxyz012345';
const PASSWORD = 'fictional-agent-pw';

describe('agent API end-to-end (PostgreSQL + HTTP)', { skip: !DB && 'set LAB_TRACKER_TEST_DATABASE (npm run test:db)' }, () => {
  let pool;
  let server;
  let base;
  let app;
  let offsetMs = 0;
  const clock = () => Date.now() + offsetMs;
  const advance = (seconds) => { offsetMs += seconds * 1000; };
  const silent = { info() {}, warn() {}, error() {} };

  const call = async (method, path, { body, token } = {}) => {
    const res = await fetch(base + path, {
      method,
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await res.text();
    return { status: res.status, json: text ? JSON.parse(text) : null };
  };
  const login = (login_id) => call('POST', '/api/agent/login', { body: { login_id, password: PASSWORD, client: { platform: 'linux', hostname: 'lab-pc-7', agent_version: '0.1.0' } } });
  const status = (token) => call('GET', '/api/agent/status', { token });
  const teacher = () => jwt.sign({ teacher_id: 1, login_id: 'teacher.demo', name: 'T', role: 'teacher' }, SECRET,
    { algorithm: 'HS256', expiresIn: '1h', subject: '1', issuer: 'lab-tracker', audience: 'lab-tracker-api' });

  before(async () => {
    pool = poolFor(DB);
    await resetSchema(pool, DB);
    await new MigrationRunner({ pool }).up({ to: LATEST_MIGRATION });
    const hash = await bcrypt.hash(PASSWORD, 10);
    await pool.query("INSERT INTO lab_sessions (lab_id, lab_name) VALUES (1, 'OS Lab')");
    await pool.query("INSERT INTO students (usn, name, login_id, password_hash) VALUES ('1XX24CS001', 'Alice', 'alice', $1), ('1XX24CS002', 'Bob', 'bob', $1)", [hash]);
    await pool.query("INSERT INTO students (usn, name, login_id, password_hash, is_active) VALUES ('1XX24CS003', 'Inactive', 'inactive', $1, FALSE)", [hash]);
    await pool.query(`INSERT INTO active_lab_sessions (lab_id, start_time, end_time, is_active)
      VALUES (1, NOW() - INTERVAL '10 minutes', NOW() + INTERVAL '60 minutes', TRUE)`);
    const config = { ...parseConfig({ JWT_SECRET: SECRET, HOST: '127.0.0.1', ACCESS_LOG: 'false' }), sessionsDir: require('os').tmpdir() };
    app = createApp({ pool, config, logger: silent, now: clock });
    server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    base = `http://127.0.0.1:${server.address().port}`;
  });

  after(async () => {
    if (server) { server.closeAllConnections(); await new Promise((r) => server.close(r)); }
    await resetSchema(pool, DB);
    await pool.end();
  });

  test('full lifecycle', async () => {
    // Wrong password and inactive student: generic 401.
    assert.equal((await call('POST', '/api/agent/login', { body: { login_id: 'alice', password: 'wrong-password-x' } })).json.code, 'INVALID_CREDENTIALS');
    assert.equal((await login('inactive')).status, 401);

    // 1. Login: new participation, connection-bound token.
    const first = await login('alice');
    assert.equal(first.status, 200);
    assert.equal(first.json.resumed, false);
    const claims = jwt.decode(first.json.token);
    assert.deepEqual([claims.role, claims.connection_id, claims.participation_id], ['student', first.json.connection_id, first.json.participation_id]);

    // 2. Heartbeat.
    assert.equal((await status(first.json.token)).json.state, 'active');

    // 3. Wi-Fi loss for 200 s (STALE for the teacher), then heartbeat resumes the SAME connection.
    advance(200);
    let view = await call('GET', '/api/active-participants', { token: teacher() });
    assert.equal(view.json.find((r) => r.usn === '1XX24CS001').connection_state, 'STALE');
    assert.equal((await status(first.json.token)).json.state, 'active');
    view = await call('GET', '/api/active-participants', { token: teacher() });
    assert.equal(view.json.find((r) => r.usn === '1XX24CS001').connection_state, 'ACTIVE');
    assert.equal(view.json.find((r) => r.usn === '1XX24CS001').session_id, first.json.connection_id, 'same connection');

    // 4. Agent restarted: re-login resumes the participation and supersedes the old connection.
    advance(10);
    const second = await login('alice');
    assert.equal(second.json.resumed, true);
    assert.equal(second.json.participation_id, first.json.participation_id);
    const revoked = await status(first.json.token);
    assert.deepEqual([revoked.status, revoked.json.code, revoked.json.close_reason], [401, 'REVOKED', 'superseded']);
    assert.equal((await status(second.json.token)).status, 200);

    // 5. Silent beyond the grace period: the next heartbeat is refused and the connection closed.
    advance(301);
    const late = await status(second.json.token);
    assert.deepEqual([late.status, late.json.close_reason], [401, 'heartbeat_timeout']);

    // 6. Bob: login then logout; the token is dead afterwards.
    const bob = await login('bob');
    assert.equal((await call('POST', '/api/agent/logout', { token: bob.json.token, body: { reason: 'student_exit' } })).status, 204);
    assert.equal((await status(bob.json.token)).json.close_reason, 'student_exit');

    // 7. Alice reconnects once more, then the lab ends: the expiry run closes it as LAB_ENDED.
    const third = await login('alice');
    assert.equal(third.json.resumed, true);
    await pool.query("UPDATE active_lab_sessions SET end_time = NOW() - INTERVAL '1 second'");
    advance(0);
    const report = await app.locals.expiryService.runOnce(new Date(clock()));
    assert.equal(report.endedSessions, 1);
    assert.deepEqual((await status(third.json.token)).json.close_reason, 'lab_ended');
    assert.equal((await call('GET', '/api/active-participants', { token: teacher() })).json.length, 0);

    // 8. Teacher history: every connection with its close reason, in order.
    const hist = await call('GET', '/api/participations/' + first.json.participation_id + '/connections', { token: teacher() });
    assert.deepEqual(hist.json.map((c) => c.close_reason), ['SUPERSEDED', 'HEARTBEAT_TIMEOUT', 'LAB_ENDED']);
    const byStudent = await call('GET', '/api/students/1XX24CS001/connections', { token: teacher() });
    assert.equal(byStudent.json.length, 3);
    assert.equal(byStudent.json[0].client_host, 'lab-pc-7');

    // 9. No lab active now: login refused with 403 NO_ACTIVE_LAB.
    assert.equal((await login('bob')).json.code, 'NO_ACTIVE_LAB');
  });
});
