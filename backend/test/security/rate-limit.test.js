'use strict';
// P4-8: login rate limiting (SEC-08, OD-13/D6: 5 failures per login ID, 100 attempts per IP, 5 min).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const bcrypt = require('bcryptjs');
const { LoginRateLimiter } = require('../../src/security/login-rate-limiter');
const { startApp } = require('../../test-support/app-under-test');

function clock(start = 1_000_000) {
  let t = start;
  return { now: () => t, advance: (ms) => { t += ms; } };
}

test('unit: 5 failures for one login ID block the 6th attempt until the window ends', () => {
  const c = clock();
  const rl = new LoginRateLimiter({ perLoginId: 5, perIp: 100, windowSeconds: 300, now: c.now });
  for (let i = 0; i < 5; i++) { assert.equal(rl.check('ip1', 'teacher.a').allowed, true); rl.recordAttempt('ip1'); rl.recordFailure('teacher.a'); }
  const v = rl.check('ip1', 'teacher.a');
  assert.deepEqual(v, { allowed: false, scope: 'login_id', retryAfterSeconds: 300 });
  assert.equal(rl.check('ip1', ' TEACHER.A ').allowed, false, 'login ID normalised');
  assert.equal(rl.check('ip1', 'teacher.b').allowed, true, 'other login IDs unaffected');
  c.advance(299_000);
  assert.equal(rl.check('ip1', 'teacher.a').retryAfterSeconds, 1);
  c.advance(1_000);
  assert.equal(rl.check('ip1', 'teacher.a').allowed, true, 'window over');
});

test('unit: success clears the login-ID failures; IP limit counts all attempts', () => {
  const c = clock();
  const rl = new LoginRateLimiter({ perLoginId: 5, perIp: 3, windowSeconds: 300, now: c.now });
  rl.recordFailure('a'); rl.recordFailure('a'); rl.recordSuccess('a');
  for (let i = 0; i < 4; i++) rl.recordFailure('a');
  assert.equal(rl.check('x', 'a').allowed, true);
  for (let i = 0; i < 3; i++) rl.recordAttempt('10.0.0.1');
  assert.deepEqual(rl.check('10.0.0.1', 'anyone'), { allowed: false, scope: 'ip', retryAfterSeconds: 300 });
  assert.equal(rl.check('10.0.0.2', 'anyone').allowed, true);
});

test('unit: tracked keys are bounded', () => {
  const rl = new LoginRateLimiter({ perLoginId: 5, perIp: 100, windowSeconds: 300, maxEntries: 50 });
  for (let i = 0; i < 1000; i++) { rl.recordFailure(`user${i}`); rl.recordAttempt(`10.0.${i >> 8}.${i & 255}`); }
  assert.ok(rl.size.loginIds <= 50 && rl.size.ips <= 50);
});

test('unit: invalid limits are refused', () => {
  assert.throws(() => new LoginRateLimiter({ perLoginId: 0, perIp: 1, windowSeconds: 1 }), RangeError);
});

async function login(h, login_id, password) {
  const res = await fetch(h.baseUrl + '/api/login', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ login_id, password }),
  });
  return { status: res.status, retryAfter: res.headers.get('retry-after'), json: await res.json() };
}

test('HTTP: 6th failed attempt -> 429 with Retry-After; correct password refused while locked; others unaffected', async () => {
  const c = clock();
  const h = await startApp({}, { now: c.now });
  try {
    const hash = await bcrypt.hash('right-password', 10);
    const row = { rows: [{ teacher_id: 1, login_id: 'teacher.demo', name: 'Demo', password_hash: hash }] };
    for (let i = 0; i < 5; i++) {
      h.pool.reset([row]);
      assert.equal((await login(h, 'teacher.demo', 'wrong-password')).status, 401);
    }
    h.pool.reset([row]);
    const sixth = await login(h, 'teacher.demo', 'right-password');
    assert.equal(sixth.status, 429);
    assert.equal(sixth.json.code, 'RATE_LIMITED');
    assert.equal(sixth.retryAfter, '300');
    assert.equal(h.pool.log.length, 0, 'no database access while locked');
    // Another teacher from the same IP is below the IP threshold and unaffected.
    h.pool.reset([{ rows: [{ teacher_id: 2, login_id: 'teacher.two', name: 'Two', password_hash: hash }] }]);
    assert.equal((await login(h, 'teacher.two', 'right-password')).status, 200);
    // After the window the correct password works again.
    c.advance(300_000);
    h.pool.reset([row]);
    assert.equal((await login(h, 'teacher.demo', 'right-password')).status, 200);
    const limited = h.logs.filter((e) => e.event === 'auth.login.rate_limited');
    assert.equal(limited.length, 1);
    assert.equal(limited[0].scope, 'login_id');
  } finally {
    await h.close();
  }
});

test('HTTP: the per-IP limit applies to all login IDs from that address', async () => {
  const h = await startApp({ LOGIN_RATE_LIMIT_PER_IP: '3', LOGIN_RATE_LIMIT_PER_ID: '50' });
  try {
    for (let i = 0; i < 3; i++) {
      h.pool.reset([{ rows: [], rowCount: 0 }]);
      assert.equal((await login(h, `student${i}`, 'whatever-pass')).status, 401);
    }
    const r = await login(h, 'someone.new', 'whatever-pass');
    assert.equal(r.status, 429);
    assert.ok(Number(r.retryAfter) > 0);
  } finally {
    await h.close();
  }
});

test('HTTP: validation errors and DB errors do not count as failed credentials', async () => {
  const h = await startApp({ LOGIN_RATE_LIMIT_PER_ID: '1' });
  try {
    assert.equal((await login(h, 'teacher.demo', '')).status, 400);
    h.pool.reset([{ error: 'db down' }]);
    assert.equal((await login(h, 'teacher.demo', 'x-password')).status, 500);
    h.pool.reset([{ rows: [], rowCount: 0 }]);
    assert.equal((await login(h, 'teacher.demo', 'x-password')).status, 401, 'first real failure still allowed');
    assert.equal((await login(h, 'teacher.demo', 'x-password')).status, 429);
  } finally {
    await h.close();
  }
});
