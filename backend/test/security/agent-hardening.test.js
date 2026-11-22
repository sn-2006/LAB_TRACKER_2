'use strict';
// Phase 6 completion: agent API hardening and the teacher view of connected students.
//   - logout accepts only the student's own exit; the stored reason is always STUDENT_EXIT (FR-PC-13)
//   - client info validated (SEC-10)
//   - 401 REVOKED carries the close reason (FR-PC-11/13)
//   - agent and teacher logins use separate rate limiters (no cross-role lockout, SEC-08)
//   - GET /api/active-participants (FR-TM-01/02)
const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const bcrypt = require('bcryptjs');
const { startApp } = require('../../test-support/app-under-test');

const HASH = bcrypt.hashSync('student_pass123', 10);
const openConn = (extra = {}) => ({
  rows: [{ student_lab_id: 501, participation_id: 5, usn: '1XX24CS001', login_time: '2026-11-22T10:00:00Z', logout_time: null, last_seen_at: '2026-11-22T10:00:00Z', close_reason: null, ...extra }],
  rowCount: 1,
});

let h;
before(async () => { h = await startApp(); });
after(async () => { await h.close(); });
beforeEach(() => { h.pool.reset(); h.logs.length = 0; });

const post = (path, body, token) => fetch(h.baseUrl + path, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
  body: body === undefined ? undefined : JSON.stringify(body),
});
const get = (path, token) => fetch(h.baseUrl + path, { headers: token ? { Authorization: `Bearer ${token}` } : {} });

test('logout: a client-supplied server-side reason is refused (400), nothing is closed', async () => {
  const token = h.studentToken({ connection_id: 501 });
  for (const reason of ['LAB_ENDED', 'superseded', 'teacher_ended', 42, { x: 1 }]) {
    h.pool.reset([openConn()]);
    const res = await post('/api/agent/logout', { reason }, token);
    assert.equal(res.status, 400, JSON.stringify(reason));
    assert.equal((await res.json()).code, 'VALIDATION');
    assert.equal(h.pool.log.filter((q) => q.text.startsWith('UPDATE')).length, 0);
  }
});

test('logout: no reason or "student_exit" -> 204 and the stored reason is the upper-case STUDENT_EXIT', async () => {
  const token = h.studentToken({ connection_id: 501 });
  for (const body of [undefined, {}, { reason: 'student_exit' }, { reason: 'STUDENT_EXIT' }]) {
    h.pool.reset([openConn(), { rows: [{ student_lab_id: 501 }], rowCount: 1 }]);
    const res = await post('/api/agent/logout', body, token);
    assert.equal(res.status, 204);
    const update = h.pool.log.find((q) => q.text.startsWith('UPDATE student_lab_sessions'));
    assert.equal(update.params[1], 'STUDENT_EXIT', 'value accepted by the 0006 CHECK constraint');
  }
});

test('login: malformed client info -> 400 VALIDATION before any database access', async () => {
  const bad = [[1, 2], 'win32', { platform: { os: 'x' } }, { hostname: 'h'.repeat(256) }, { agent_version: 5 }];
  for (const client of bad) {
    h.pool.reset();
    const res = await post('/api/agent/login', { login_id: 'alice', password: 'student_pass123', client });
    assert.equal(res.status, 400, JSON.stringify(client));
    assert.equal(h.pool.log.length, 0);
  }
});

test('status: 401 REVOKED states why the connection is closed', async () => {
  const token = h.studentToken({ connection_id: 501 });
  for (const [reason, expected] of [['SUPERSEDED', 'superseded'], ['HEARTBEAT_TIMEOUT', 'heartbeat_timeout'], ['LAB_ENDED', 'lab_ended']]) {
    h.pool.reset([openConn({ logout_time: '2026-11-22T10:05:00Z', close_reason: reason })]);
    const res = await get('/api/agent/status', token);
    assert.equal(res.status, 401);
    const json = await res.json();
    assert.equal(json.code, 'REVOKED');
    assert.equal(json.close_reason, expected);
  }
});

test('status: a connection silent beyond the grace period is closed by the heartbeat itself', async () => {
  const token = h.studentToken({ connection_id: 501 });
  h.pool.reset([
    openConn(),                 // middleware: still open (expiry run not reached yet)
    { rows: [], rowCount: 0 },  // touchConnection with grace cutoff: nothing touched (expired in the same statement)
    openConn({ logout_time: '2026-11-22T10:00:00Z', close_reason: 'HEARTBEAT_TIMEOUT' }), // findConnectionState
  ]);
  const res = await get('/api/agent/status', token);
  assert.equal(res.status, 401);
  assert.equal((await res.json()).close_reason, 'heartbeat_timeout');
  const touch = h.pool.log[1];
  assert.match(touch.text, /WITH expired AS/);
  assert.equal(touch.params.length, 3, 'now, connection id, grace cutoff');
});

test('a student token without a connection binding is rejected', async () => {
  const res = await get('/api/agent/status', h.studentToken({ connection_id: undefined }));
  assert.equal(res.status, 401);
  assert.equal(h.pool.log.length, 0);
});

test('failed agent logins with a teacher login ID do not lock the teacher out (separate limiters)', async () => {
  const t = await startApp({ LOGIN_RATE_LIMIT_PER_ID: '2' });
  try {
    for (let i = 0; i < 3; i++) {
      t.pool.reset([{ rows: [], rowCount: 0 }]);
      await fetch(t.baseUrl + '/api/agent/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ login_id: 'teacher.demo', password: 'guess-guess' }) });
    }
    t.pool.reset([{ rows: [], rowCount: 0 }]);
    const agentAgain = await fetch(t.baseUrl + '/api/agent/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ login_id: 'teacher.demo', password: 'guess-guess' }) });
    assert.equal(agentAgain.status, 429, 'agent limiter engaged');
    t.pool.reset([{ rows: [{ teacher_id: 1, login_id: 'teacher.demo', name: 'T', password_hash: await bcrypt.hash('right-password', 10) }] }]);
    const teacher = await fetch(t.baseUrl + '/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ login_id: 'teacher.demo', password: 'right-password' }) });
    assert.equal(teacher.status, 200, 'teacher login unaffected');
  } finally {
    await t.close();
  }
});

test('the agent login logs success with participation and connection, never the password or token', async () => {
  h.pool.reset([
    { rows: [{ usn: '1XX24CS001', name: 'Alice', login_id: 'alice', clg_email: null, password_hash: HASH, is_active: true }], rowCount: 1 },
    { rows: [{ lab_session_id: 1, lab_id: 1, start_time: new Date(Date.now() - 60000).toISOString(), end_time: new Date(Date.now() + 3600000).toISOString(), is_active: true }], rowCount: 1 },
    { rows: [{}], rowCount: 1 },          // per-student join lock (Phase 8)
    { rows: [], rowCount: 0 },
    { rows: [], rowCount: 0 },
    { rows: [{ participation_id: 5, first_joined_at: new Date().toISOString() }], rowCount: 1 },
    { rows: [{ student_lab_id: 501 }], rowCount: 1 },
  ]);
  const res = await post('/api/agent/login', { login_id: 'alice', password: 'student_pass123', client: { platform: 'linux' } });
  assert.equal(res.status, 200);
  const { token } = await res.json();
  const ok = h.logs.find((e) => e.event === 'agent.login.success');
  assert.equal(ok.connection_id, 501);
  const all = JSON.stringify(h.logs);
  assert.ok(!all.includes('student_pass123') && !all.includes(token));
});

test('GET /api/active-participants: teacher only; returns connection state from last_seen_at', async () => {
  const now = Date.now();
  h.pool.reset([{ rows: [
    { usn: 'U1', name: 'A', session_id: 1, participation_id: 10, lab_session_id: 3, login_time: new Date(now - 600000), last_seen_at: new Date(now - 5000) },
    { usn: 'U2', name: 'B', session_id: 2, participation_id: 11, lab_session_id: 3, login_time: new Date(now - 600000), last_seen_at: new Date(now - 120000) },
  ] }]);
  const res = await get('/api/active-participants', h.teacherToken());
  assert.equal(res.status, 200);
  const rows = await res.json();
  assert.deepEqual(rows.map((r) => [r.usn, r.connection_state, r.lab_session_id]), [['U1', 'ACTIVE', 3], ['U2', 'STALE', 3]]);
  assert.match(h.pool.log[0].text, /JOIN lab_participations/);

  assert.equal((await get('/api/active-participants')).status, 401);
  assert.equal((await get('/api/active-participants', h.studentToken())).status, 403);
});

test('connection history routes validate their parameters', async () => {
  const t = h.teacherToken();
  for (const id of ['5abc', '0', '-1', '1.5']) {
    h.pool.reset();
    const res = await get(`/api/participations/${id}/connections`, t);
    assert.equal(res.status, 400, id);
    assert.equal(h.pool.log.length, 0);
  }
  const long = await get(`/api/students/${'U'.repeat(33)}/connections`, t);
  assert.equal(long.status, 400);
  // Phase 8 (FR-HI-04): /history exists now; an unknown student gives 404.
  h.pool.reset([{ rows: [], rowCount: 0 }]);
  const unknown = await get('/api/students/1XX24CS999/history', t);
  assert.equal(unknown.status, 404);
  assert.equal((await unknown.json()).code, 'NOT_FOUND');
});
