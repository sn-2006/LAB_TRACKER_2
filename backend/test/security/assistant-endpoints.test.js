'use strict';
// Phase 9C security checks of the Lab Assistant API (fake database):
//   - missing / teacher / student / forged / garbage tokens -> 401 or 403 without any database access
//   - a valid assistant token whose account is inactive or missing -> 401 ACCOUNT_DISABLED
//   - assistant login validates input before the database and never echoes the password
const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');
const { startApp } = require('../../test-support/app-under-test');

let h;
before(async () => { h = await startApp(); });
after(async () => { await h.close(); });
beforeEach(() => { h.pool.reset(); h.logs.length = 0; });

const PATHS = ['/api/assistant/me', '/api/assistant/laboratory', '/api/assistant/sessions', '/api/assistant/sessions/5',
  '/api/assistant/subjects', '/api/assistant/connectivity', '/api/assistant/health'];
const get = (path, token) => fetch(h.baseUrl + path, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
const assistantToken = (claims = {}, secret) => {
  const payload = { assistant_id: 7, login_id: 'asst.one', name: 'A', role: 'lab_assistant', ...claims };
  const opts = { algorithm: 'HS256', expiresIn: '1h', subject: 'assistant:7', issuer: 'lab-tracker', audience: 'lab-tracker-api' };
  if (secret) return jwt.sign(payload, secret, opts);
  return h.teacherToken({ ...payload, teacher_id: undefined }, {});
};

test('assistant endpoints refuse other roles and invalid tokens before any database access', async () => {
  const forged = assistantToken({}, 'another-secret-value-that-is-long-enough-0123456789');
  for (const path of PATHS) {
    for (const [label, token, status] of [['none', null, 401], ['teacher', h.teacherToken(), 403], ['student', h.studentToken(), 403],
      ['forged', forged, 401], ['garbage', 'a.b.c', 401]]) {
      h.pool.reset();
      const res = await get(path, token);
      assert.equal(res.status, status, `${path} with ${label}`);
      assert.equal(h.pool.log.length, 0, `${path} with ${label} queried the database`);
    }
  }
});

test('valid assistant token but inactive or unknown account -> 401 ACCOUNT_DISABLED (checked on every request)', async () => {
  const token = assistantToken();
  assert.equal(jwt.decode(token).role, 'lab_assistant');
  h.pool.reset([{ rows: [] }]);
  const res = await get('/api/assistant/laboratory', token);
  assert.deepEqual([res.status, (await res.json()).code], [401, 'ACCOUNT_DISABLED']);
  assert.match(h.pool.log[0].text, /FROM lab_assistants a WHERE a\.assistant_id = \$1 AND a\.is_active = TRUE/);
  assert.deepEqual(h.pool.log[0].params, [7]);
  h.pool.reset();
  assert.equal((await get('/api/assistant/me', assistantToken({ assistant_id: 'x' }))).status, 401, 'malformed assistant id: no query');
  assert.equal(h.pool.log.length, 0);
});

test('assistant session detail of another laboratory is 404 like a missing one', async () => {
  const token = assistantToken();
  const me = { rows: [{ assistant_id: 7, login_id: 'asst.one', name: 'A', lab_id: 1 }] };
  h.pool.reset([me, { rows: [{ lab_session_id: 5, lab_id: 2 }] }]);
  const foreign = await get('/api/assistant/sessions/5', token);
  h.pool.reset([me, { rows: [] }]);
  const missing = await get('/api/assistant/sessions/5', token);
  const [f, m] = [await foreign.json(), await missing.json()];
  assert.deepEqual([foreign.status, f.code, f.error], [missing.status, m.code, m.error]);
  assert.equal(foreign.status, 404);
});

test('assistant login: invalid input -> 400 before the database; failures are generic; password never logged', async () => {
  for (const body of [{}, { login_id: 'a' }, { login_id: 5, password: 'x' }, { login_id: 'a', password: 'p'.repeat(1025) }]) {
    h.pool.reset();
    const res = await fetch(`${h.baseUrl}/api/assistant/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    assert.equal(res.status, 400);
    assert.equal(h.pool.log.length, 0);
  }
  h.pool.reset([{ rows: [] }]);
  const res = await fetch(`${h.baseUrl}/api/assistant/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ login_id: 'nobody', password: 'secret-value-123' }) });
  assert.deepEqual([res.status, (await res.json()).code], [401, 'INVALID_CREDENTIALS']);
  assert.ok(!JSON.stringify(h.logs).includes('secret-value-123'));
  assert.ok(h.logs.some((e) => e.event === 'auth.login.failure' && e.role === 'lab_assistant'));
});
