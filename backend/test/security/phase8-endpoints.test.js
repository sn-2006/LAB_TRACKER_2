'use strict';
// Phase 8 security checks of the new teacher endpoints (SEC-01/09/10, FR-HI, FR-TM-05):
//   - no token / a student token / a token for the wrong audience -> 401 or 403, no database access
//   - malformed path and query parameters -> 400 VALIDATION before any database access
//   - error bodies never contain SQL or stack traces
const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');
const { startApp } = require('../../test-support/app-under-test');

let h;
before(async () => { h = await startApp(); });
after(async () => { await h.close(); });
beforeEach(() => { h.pool.reset(); });

const PID = 5; // participation ids are integers
const ENDPOINTS = [
  ['GET', '/api/labs'], ['GET', '/api/labs/1'], ['GET', '/api/labs/1/attendance'], ['GET', '/api/students?q=a'],
  ['GET', '/api/students/1XX24CS001/history'], ['GET', `/api/participations/${PID}/events`], ['GET', '/api/attendance'],
  ['POST', '/api/end-lab'], ['POST', '/api/start-lab'],
];
const send = (method, path, token, body) => fetch(h.baseUrl + path, {
  method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
  body: method === 'POST' ? JSON.stringify(body || {}) : undefined,
});

test('every Phase 8 teacher endpoint refuses missing, student and forged tokens without touching the database', async () => {
  // Valid shape and claims, signed with a different secret.
  const forged = jwt.sign({ teacher_id: 1, login_id: 'teacher.demo', name: 'Demo Teacher', role: 'teacher' }, 'another-secret-value-that-is-long-enough-0123456789',
    { algorithm: 'HS256', expiresIn: '1h', subject: '1', issuer: 'lab-tracker', audience: 'lab-tracker-api' });
  for (const [method, path] of ENDPOINTS) {
    for (const [label, token] of [['none', null], ['student', h.studentToken({ connection_id: 1 })], ['forged', forged], ['garbage', 'abc.def.ghi']]) {
      h.pool.reset();
      const res = await send(method, path, token);
      assert.ok([401, 403].includes(res.status), `${method} ${path} with ${label} token -> ${res.status}`);
      assert.equal(h.pool.log.length, 0, `${method} ${path} with ${label} token queried the database`);
    }
  }
});

test('malformed parameters -> 400 VALIDATION before any database access', async () => {
  const teacher = h.teacherToken();
  const bad = [
    '/api/labs?size=0', '/api/labs?size=101', '/api/labs?page=-1', '/api/labs?page=abc',
    '/api/labs/abc', '/api/labs/0', '/api/labs/1.5', '/api/labs/abc/attendance',
    `/api/students?q=${'x'.repeat(65)}`, `/api/students/${'U'.repeat(33)}/history`,
    `/api/participations/${PID}/events?limit=0`, `/api/participations/${PID}/events?limit=201`,
    `/api/participations/${PID}/events?after=not-a-cursor`,
    `/api/participations/${PID}/events?after=${Buffer.from("2026-11-22T10:00:00.000Z|x' OR 1=1").toString('base64url')}`,
    '/api/participations/not-a-number/events', '/api/participations/0/events',
  ];
  for (const path of bad) {
    h.pool.reset();
    const res = await send('GET', path, teacher);
    const body = await res.json();
    assert.equal(res.status, 400, `${path} -> ${res.status}`);
    assert.equal(body.code, 'VALIDATION', path);
    assert.equal(h.pool.log.length, 0, `${path} queried the database`);
  }
  for (const body of [{ lab_session_id: 'x' }, { lab_session_id: -1 }, { lab_session_id: 1.5 }]) {
    h.pool.reset();
    const res = await send('POST', '/api/end-lab', teacher, body);
    assert.equal(res.status, 400, JSON.stringify(body));
    assert.equal(h.pool.log.length, 0);
  }
});

test('database failures on the new endpoints return a generic 500 without SQL or stack traces', async () => {
  const teacher = h.teacherToken();
  for (const path of ['/api/labs', '/api/labs/1', '/api/students?q=a', '/api/students/1XX24CS001/history', `/api/participations/${PID}/events`]) {
    const error = { error: 'relation "secret_table" does not exist at SELECT password_hash FROM teachers' };
    h.pool.reset([error, error, error]);
    const res = await send('GET', path, teacher);
    const text = await res.text();
    assert.equal(res.status, 500, path);
    assert.doesNotMatch(text, /secret_table|SELECT|password_hash|at \w+ \(/, path);
  }
});
