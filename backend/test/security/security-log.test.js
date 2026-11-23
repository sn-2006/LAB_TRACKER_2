'use strict';
// P4-8: security events are logged (SEC-13) and logs never contain passwords or tokens (SEC-14).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const bcrypt = require('bcryptjs');
const { startApp } = require('../../test-support/app-under-test');

const PASSWORD = 'fictional-right-password';
const WRONG = 'fictional-wrong-password';

const post = (h, path, body, token) => fetch(h.baseUrl + path, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
  body: JSON.stringify(body),
}).then(async (r) => ({ status: r.status, json: await r.json() }));

test('login success/failure, lab start/end and legacy calls are logged without secrets', async () => {
  const h = await startApp({ LEGACY_STUDENT_API: 'true' });
  try {
    const row = { rows: [{ teacher_id: 4, login_id: 'teacher.demo', name: 'Demo', password_hash: await bcrypt.hash(PASSWORD, 10) }] };
    h.pool.reset([row]);
    assert.equal((await post(h, '/api/login', { login_id: 'teacher.demo', password: WRONG })).status, 401);
    h.pool.reset([row]);
    const ok = await post(h, '/api/login', { login_id: 'teacher.demo', password: PASSWORD });
    assert.equal(ok.status, 200);
    const token = ok.json.token;

    const lab = { lab_session_id: 12, lab_id: 1, start_time: new Date(Date.now() - 1000).toISOString(), end_time: new Date(Date.now() + 3600e3).toISOString(), is_active: true };
    // Phase 8 sequences: start = lock, overlap check, insert; end = find running, end early, close its
    // connections + participations, close legacy sessions, attendance (occurrence lookup).
    // Phase 9A: laboratory + subject lookups first.
    h.pool.reset([{ rows: [{ lab_id: 1, in_service: true }] }, { rows: [{ subject_id: 1, is_active: true }] }, { rows: [{}] }, { rows: [], rowCount: 0 }, { rows: [lab] }]);
    assert.equal((await post(h, '/api/start-lab', { duration: 60, lab_id: 1, subject_id: 1 }, token)).status, 200);
    h.pool.reset([{ rows: [lab] }, { rows: [{ ...lab, is_active: false }] }, { rows: [], rowCount: 0 }, { rows: [], rowCount: 0 },
      { rows: [], rowCount: 0 }, { rows: [{ ...lab, created_by: 4, attendance_finalized_at: null, end_time: new Date(Date.now() + 3600e3) }] }]);
    assert.equal((await post(h, '/api/end-lab', {}, token)).status, 200);
    h.pool.reset([{ rows: [], rowCount: 0 }]);
    await post(h, '/api/start-session', { login_id: 'ghost' });

    const ev = (name) => h.logs.filter((e) => e.event === name);
    assert.deepEqual(ev('auth.login.failure').map((e) => [e.login_id, e.reason]), [['teacher.demo', 'invalid_credentials']]);
    assert.equal(ev('auth.login.success').length, 1);
    assert.ok(ev('auth.login.success')[0].ip);
    assert.deepEqual(ev('lab.start').map((e) => [e.teacher_id, e.lab_session_id, e.status]), [[4, 12, 'active']]);
    assert.deepEqual(ev('lab.end').map((e) => [e.teacher_id, e.lab_session_id]), [[4, 12]]);
    assert.equal(ev('legacy.call').length, 1);

    const all = JSON.stringify(h.logs);
    for (const secret of [PASSWORD, WRONG, token, token.split('.')[2]]) assert.ok(!all.includes(secret), 'secret logged');
    assert.ok(!/\$2[aby]\$/.test(all), 'hash logged');
  } finally {
    await h.close();
  }
});

test('long login IDs are truncated in the log', async () => {
  const h = await startApp();
  try {
    h.pool.reset([{ rows: [], rowCount: 0 }]);
    await post(h, '/api/login', { login_id: 'x'.repeat(120), password: 'some-password' });
    assert.equal(h.logs.find((e) => e.event === 'auth.login.failure').login_id.length, 64);
  } finally {
    await h.close();
  }
});
