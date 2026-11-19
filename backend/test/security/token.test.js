'use strict';
// P4-7: token issuing/verification (SEC-01, SEC-03, FR-TA-01) and role authorisation.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const { TokenService, ISSUER, AUDIENCE } = require('../../src/services/token.service');
const { startApp, TEST_SECRET } = require('../../test-support/app-under-test');

const teacher = { teacher_id: 7, login_id: 'teacher.demo', name: 'Demo' };
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');

test('issued teacher token: HS256, role/sub/iss/aud, configured lifetime, original claims kept', () => {
  const svc = new TokenService({ secret: TEST_SECRET, teacherTtlSeconds: 1800 });
  const token = svc.issueTeacherToken(teacher);
  const { header, payload } = jwt.decode(token, { complete: true });
  assert.equal(header.alg, 'HS256');
  assert.equal(payload.role, 'teacher');
  assert.equal(payload.sub, '7');
  assert.equal(payload.iss, ISSUER);
  assert.equal(payload.aud, AUDIENCE);
  assert.equal(payload.exp - payload.iat, 1800);
  assert.deepEqual([payload.teacher_id, payload.login_id, payload.name], [7, 'teacher.demo', 'Demo']);
  assert.equal(svc.verify(token).teacher_id, 7);
});

test('default lifetime stays 12 hours', () => {
  const p = jwt.decode(new TokenService({ secret: TEST_SECRET }).issueTeacherToken(teacher));
  assert.equal(p.exp - p.iat, 12 * 3600);
});

test('verification rejects alg none, other algorithms, wrong secret, wrong iss/aud, expiry and tampering', () => {
  const svc = new TokenService({ secret: TEST_SECRET });
  const claims = { ...teacher, role: 'teacher', sub: '7', iss: ISSUER, aud: AUDIENCE };
  const now = Math.floor(Date.now() / 1000);
  const good = svc.issueTeacherToken(teacher);
  const [h, p, s] = good.split('.');
  const bad = {
    'alg none': `${b64({ alg: 'none', typ: 'JWT' })}.${b64({ ...claims, iat: now, exp: now + 60 })}.`,
    HS512: jwt.sign(claims, TEST_SECRET, { algorithm: 'HS512' }),
    HS384: jwt.sign(claims, TEST_SECRET, { algorithm: 'HS384' }),
    'wrong secret': jwt.sign(claims, crypto.randomBytes(48).toString('hex'), { algorithm: 'HS256' }),
    'wrong issuer': jwt.sign({ ...claims, iss: 'someone-else' }, TEST_SECRET, { algorithm: 'HS256' }),
    'wrong audience': jwt.sign({ ...claims, aud: 'other-api' }, TEST_SECRET, { algorithm: 'HS256' }),
    'no issuer/audience (pre-Phase-4 shape)': jwt.sign(teacher, TEST_SECRET, { expiresIn: '1h' }),
    expired: jwt.sign({ ...claims, exp: now - 10 }, TEST_SECRET, { algorithm: 'HS256' }),
    'tampered payload': `${h}.${b64({ ...jwt.decode(good), teacher_id: 1 })}.${s}`,
    garbage: 'not.a.token',
  };
  for (const [label, token] of Object.entries(bad)) assert.throws(() => svc.verify(token), Error, label);
  assert.ok(p && s);
});

let h;
before(async () => { h = await startApp(); });
after(async () => { await h.close(); });

async function me(token) {
  const res = await fetch(h.baseUrl + '/api/me', { headers: token ? { Authorization: `Bearer ${token}` } : {} });
  return { status: res.status, json: await res.json() };
}

test('HTTP: a valid teacher token passes; /api/me returns the claims (contract kept)', async () => {
  const r = await me(h.teacherToken());
  assert.equal(r.status, 200);
  assert.equal(r.json.teacher.teacher_id, 1);
  assert.equal(r.json.teacher.login_id, 'teacher.demo');
  assert.equal(r.json.teacher.role, 'teacher');
});

test('HTTP: a student token on a teacher route -> 403 FORBIDDEN_ROLE (SEC-03)', async () => {
  const r = await me(h.teacherToken({ role: 'student' }));
  assert.equal(r.status, 403);
  assert.equal(r.json.code, 'FORBIDDEN_ROLE');
  assert.equal(r.json.error, 'Forbidden');
});

test('HTTP: a token without a role (issued before Phase 4) -> 401, so the dashboard logs out', async () => {
  const legacy = jwt.sign({ teacher_id: 1, login_id: 'teacher.demo', name: 'Demo Teacher' }, TEST_SECRET,
    { expiresIn: '1h', issuer: ISSUER, audience: AUDIENCE });
  const r = await me(legacy);
  assert.equal(r.status, 401);
  assert.equal(r.json.code, 'INVALID_TOKEN');
  const old = await me(jwt.sign({ teacher_id: 1 }, TEST_SECRET, { expiresIn: '1h' }));
  assert.equal(old.status, 401);
});

test('HTTP: every protected route enforces the teacher role', async () => {
  const student = h.teacherToken({ role: 'student' });
  const routes = [['GET', '/api/me'], ['GET', '/api/active-sessions'], ['GET', '/api/next-lab'], ['GET', '/api/attendance'],
    ['POST', '/api/start-lab'], ['POST', '/api/end-lab'], ['POST', '/api/lab/start'], ['POST', '/api/lab/stop'], ['POST', '/api/time-adjustment']];
  for (const [method, path] of routes) {
    h.pool.reset();
    const res = await fetch(h.baseUrl + path, { method, headers: { Authorization: `Bearer ${student}`, 'Content-Type': 'application/json' }, body: method === 'POST' ? '{}' : undefined });
    assert.equal(res.status, 403, path);
    assert.equal(h.pool.log.length, 0, `${path} touched the database`);
  }
});

test('HTTP: login issues a token with the configured TTL', async () => {
  const t = await startApp({ TEACHER_TOKEN_TTL: '30m' });
  try {
    const bcrypt = require('bcryptjs');
    t.pool.reset([{ rows: [{ teacher_id: 3, login_id: 'x', name: 'X', password_hash: await bcrypt.hash('right-password', 10) }] }]);
    const res = await fetch(t.baseUrl + '/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ login_id: 'x', password: 'right-password' }) });
    const body = await res.json();
    assert.equal(res.status, 200);
    const p = jwt.verify(body.token, TEST_SECRET, { algorithms: ['HS256'], issuer: ISSUER, audience: AUDIENCE });
    assert.equal(p.exp - p.iat, 1800);
    assert.equal(p.role, 'teacher');
  } finally {
    await t.close();
  }
});
