'use strict';
// P4-2: central error handling (SEC-09, FR-AD-04, SEC-10 body limit, S7 fixed).
const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');
const { startApp } = require('../../test-support/app-under-test');

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const INTERNAL = 'relation "secret_internal_table" does not exist';

let h;
// Legacy endpoints are off by default since P4-4; enabled here (loopback test server) so their error
// responses stay covered by the envelope tests.
before(async () => { h = await startApp({ LEGACY_STUDENT_API: 'true' }); });
after(async () => { await h.close(); });
beforeEach(() => { h.pool.reset(); h.logs.length = 0; });

async function call(method, path, { body, rawBody, token, headers = {} } = {}) {
  const hdrs = { ...headers };
  if (body !== undefined || rawBody !== undefined) hdrs['Content-Type'] = 'application/json';
  if (token) hdrs.Authorization = `Bearer ${token}`;
  const res = await fetch(h.baseUrl + path, { method, headers: hdrs, body: rawBody !== undefined ? rawBody : body && JSON.stringify(body) });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* not JSON */ }
  return { res, text, json };
}

function assertEnvelope({ res, json, text }, status, code) {
  assert.equal(res.status, status);
  assert.match(res.headers.get('content-type'), /application\/json/);
  assert.equal(typeof json.error, 'string');
  assert.equal(json.code, code);
  assert.match(json.correlation_id, UUID);
  assert.equal(res.headers.get('x-correlation-id'), json.correlation_id);
  assert.ok(!text.includes(INTERNAL), 'internal error text leaked');
  assert.ok(!/at .+\.js:\d+/.test(text), 'stack trace leaked');
}

test('forced DB error: body has exactly {error, code, correlation_id}; details logged server-side', async () => {
  h.pool.reset([{ error: INTERNAL, code: '42P01' }]);
  const r = await call('GET', '/api/attendance', { token: h.teacherToken() });
  assertEnvelope(r, 500, 'INTERNAL_ERROR');
  assert.deepEqual(Object.keys(r.json).sort(), ['code', 'correlation_id', 'error']);
  assert.equal(r.json.error, 'Failed to fetch attendance');
  const logged = h.logs.find((e) => e.event === 'http.error');
  assert.equal(logged.correlation_id, r.json.correlation_id);
  assert.equal(logged.error_message, INTERNAL);
  assert.equal(logged.error_code, '42P01');
  assert.equal(logged.path, '/api/attendance');
});

test('every former `details` leak is closed', async () => {
  const token = h.teacherToken();
  const probes = [
    ['POST', '/api/start-lab', { duration: 60, lab_id: 1, subject_id: 1 }],
    ['POST', '/api/start-session', { login_id: 'demo_student1' }],
    ['GET', '/api/attendance', undefined],
  ];
  for (const [method, path, body] of probes) {
    h.pool.reset([{ error: INTERNAL }]);
    const r = await call(method, path, { body, token });
    assertEnvelope(r, 500, 'INTERNAL_ERROR');
    assert.equal(r.json.details, undefined);
  }
});

test('health: DB failure -> 503 DB_UNAVAILABLE with status "error" and no internal text', async () => {
  h.pool.reset([{ error: INTERNAL }]);
  const r = await call('GET', '/api/health');
  assertEnvelope(r, 503, 'DB_UNAVAILABLE');
  assert.equal(r.json.status, 'error');
  assert.equal(r.json.message, undefined);
});

test('health: success unchanged', async () => {
  h.pool.reset([{ rows: [{ now: '2020-01-01T10:00:00.000Z' }] }]);
  const r = await call('GET', '/api/health');
  assert.equal(r.res.status, 200);
  assert.deepEqual(r.json, { status: 'ok', db_time: '2020-01-01T10:00:00.000Z' });
});

test('malformed JSON -> 400 MALFORMED_JSON (JSON, not an HTML error page)', async () => {
  const r = await call('POST', '/api/login', { rawBody: '{not json' });
  assertEnvelope(r, 400, 'MALFORMED_JSON');
  assert.equal(h.logs.filter((e) => e.level === 'error').length, 0, 'client errors are not logged as server errors');
});

test('body over 100 KB -> 413 PAYLOAD_TOO_LARGE; just under is accepted', async () => {
  const big = { login_id: 'x', password: 'p'.repeat(101 * 1024) };
  assertEnvelope(await call('POST', '/api/login', { body: big }), 413, 'PAYLOAD_TOO_LARGE');
  h.pool.reset([{ rows: [], rowCount: 0 }]);
  // 90 KB body (padding in an ignored field) passes the parser and reaches the login logic.
  const ok = await call('POST', '/api/login', { body: { login_id: 'x', password: 'p', padding: 'p'.repeat(90 * 1024) } });
  assert.equal(ok.res.status, 401);
});

test('unsupported content encoding -> 415 JSON envelope', async () => {
  const r = await call('POST', '/api/login', { body: { a: 1 }, headers: { 'Content-Encoding': 'br-unknown' } });
  assertEnvelope(r, 415, 'UNSUPPORTED_ENCODING');
});

test('401s keep their messages and gain codes', async () => {
  const none = await call('GET', '/api/me');
  assertEnvelope(none, 401, 'UNAUTHORIZED');
  assert.equal(none.json.error, 'Unauthorized');

  const bad = await call('GET', '/api/me', { token: 'not-a-valid-token' });
  assertEnvelope(bad, 401, 'INVALID_TOKEN');
  assert.equal(bad.json.error, 'Invalid or expired token');

  const expired = jwt.sign({ teacher_id: 1, role: 'teacher', exp: Math.floor(Date.now() / 1000) - 60 },
    require('../../test-support/app-under-test').TEST_SECRET, { issuer: 'lab-tracker', audience: 'lab-tracker-api' });
  const exp = await call('GET', '/api/me', { token: expired });
  assertEnvelope(exp, 401, 'TOKEN_EXPIRED');
  assert.equal(exp.json.error, 'Invalid or expired token');
});

test('4xx validation and domain errors keep messages and gain codes', async () => {
  const v = await call('POST', '/api/login', { body: {} });
  assertEnvelope(v, 400, 'VALIDATION');
  assert.equal(v.json.error, 'login_id and password required');

  h.pool.reset([{ rows: [], rowCount: 0 }]);
  const c = await call('POST', '/api/login', { body: { login_id: 'nobody', password: 'x' } });
  assertEnvelope(c, 401, 'INVALID_CREDENTIALS');
  assert.equal(c.json.error, 'Invalid credentials');

  h.pool.reset([{ rows: [], rowCount: 0 }]);
  const nr = await call('POST', '/api/start-session', { body: { login_id: 'ghost' } });
  assertEnvelope(nr, 404, 'NOT_REGISTERED');
  // scripts/start_lab.sh extracts the message with grep -o '"error":"[^"]*"'
  assert.match(nr.text, /"error":"User not registered! \(ghost\)"/);
});

test('health: a programming error in the check is also reported as 503 without internals', async () => {
  // A scripted result without `rows[0].now` makes the repository throw a TypeError.
  h.pool.reset([{ rows: [] }]);
  const r = await call('GET', '/api/health');
  assertEnvelope(r, 503, 'DB_UNAVAILABLE');
  assert.match(h.logs.find((e) => e.event === 'http.error').error_name, /TypeError/);
});

test('error handler: a non-AppError becomes a generic 500 INTERNAL_ERROR and is logged', () => {
  const { createErrorHandler } = require('../../src/middleware/error-handler');
  const logged = [];
  const handler = createErrorHandler({ logger: { error: (event, f) => logged.push({ event, ...f }) } });
  const res = { headersSent: false, statusCode: 0, body: null, status(s) { this.statusCode = s; return this; }, json(b) { this.body = b; } };
  handler(new RangeError(INTERNAL), { correlationId: 'cid-1', method: 'GET', originalUrl: '/x?y=1' }, res, () => {});
  assert.equal(res.statusCode, 500);
  assert.deepEqual(res.body, { error: 'Internal server error', code: 'INTERNAL_ERROR', correlation_id: 'cid-1' });
  assert.equal(logged[0].error_name, 'RangeError');
  assert.equal(logged[0].error_message, INTERNAL);
  assert.equal(logged[0].path, '/x');
});

test('error handler: nothing is written when headers were already sent', () => {
  const { createErrorHandler } = require('../../src/middleware/error-handler');
  const handler = createErrorHandler({ logger: { error: () => {} } });
  let written = false;
  const res = { headersSent: true, status() { written = true; return this; }, json() { written = true; } };
  handler(new Error('late'), { correlationId: 'c', method: 'GET', originalUrl: '/' }, res, () => {});
  assert.equal(written, false);
});

test('each request gets its own correlation ID, also on success', async () => {
  h.pool.reset([{ rows: [] }, { rows: [] }]);
  const a = await call('GET', '/api/current-lab');
  const b = await call('GET', '/api/current-lab');
  assert.equal(a.res.status, 200);
  assert.match(a.res.headers.get('x-correlation-id'), UUID);
  assert.notEqual(a.res.headers.get('x-correlation-id'), b.res.headers.get('x-correlation-id'));
});

test('unknown routes keep the Express default 404 (unchanged contract)', async () => {
  const r = await call('GET', '/api/does-not-exist');
  assert.equal(r.res.status, 404);
  assert.match(r.text, /Cannot GET \/api\/does-not-exist/);
});
