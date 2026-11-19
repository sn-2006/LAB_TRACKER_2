'use strict';
// P4-3: route-level input validation (SEC-10) and parameterised start-lab SQL (SEC-11, S9).
const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { startApp } = require('../../test-support/app-under-test');

let h;
let token;
before(async () => { h = await startApp(); token = h.teacherToken(); });
after(async () => { await h.close(); });
beforeEach(() => { h.pool.reset(); h.logs.length = 0; });

async function post(path, body, { auth = true } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (auth) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(h.baseUrl + path, { method: 'POST', headers, body: JSON.stringify(body) });
  return { status: res.status, json: await res.json().catch(() => null) };
}

const row = { lab_session_id: 9, lab_id: 1, start_time: '2099-01-01T10:00:00.000Z', end_time: '2099-01-01T11:00:00.000Z', is_active: true };

test('start-lab: invalid duration -> 400 VALIDATION, no query sent', async () => {
  for (const duration of ['abc', -5, '0', 1.5, '1e3', 1441, { a: 1 }, [60], true]) {
    h.pool.reset();
    const r = await post('/api/start-lab', { duration });
    assert.equal(r.status, 400, JSON.stringify(duration));
    assert.equal(r.json.code, 'VALIDATION');
    assert.equal(h.pool.log.length, 0);
  }
});

test('start-lab: invalid scheduled_start -> 400 VALIDATION, no query sent', async () => {
  for (const scheduled_start of ['not-a-date', '2099-01-01', "2099-01-01T10:00:00Z'::timestamptz); --", 12345, { x: 1 }]) {
    h.pool.reset();
    const r = await post('/api/start-lab', { duration: 30, scheduled_start });
    assert.equal(r.status, 400, JSON.stringify(scheduled_start));
    assert.equal(r.json.code, 'VALIDATION');
    assert.equal(h.pool.log.length, 0);
  }
});

test('start-lab: duration as number or digit string (dashboard number input) is accepted', async () => {
  for (const duration of [60, '60']) {
    h.pool.reset([{ rows: [row] }]);
    const r = await post('/api/start-lab', { duration });
    assert.equal(r.status, 200);
    assert.deepEqual(h.pool.log[0].params, ['60 minutes', null]);
  }
});

test('start-lab SQL is fully parameterised; the start value travels as a parameter', async () => {
  h.pool.reset([{ rows: [row] }]);
  const r = await post('/api/start-lab', { duration: 30, scheduled_start: '2099-01-01T15:30:00+05:30' });
  assert.equal(r.status, 200);
  assert.equal(r.json.status, 'scheduled');
  const q = h.pool.log[0];
  assert.ok(!q.text.includes('2099'), 'value must not be interpolated into SQL text');
  assert.match(q.text, /COALESCE\(\$2::TIMESTAMPTZ, NOW\(\)\)/);
  assert.deepEqual(q.params, ['30 minutes', '2099-01-01T10:00:00.000Z']);
});

test('start-lab: empty/null scheduled_start means "start now" (unchanged)', async () => {
  for (const scheduled_start of [null, '']) {
    h.pool.reset([{ rows: [{ ...row, start_time: new Date(Date.now() - 1000).toISOString() }] }]);
    const r = await post('/api/start-lab', { duration: 30, scheduled_start });
    assert.equal(r.status, 200);
    assert.equal(r.json.status, 'active');
    assert.equal(h.pool.log[0].params[1], null);
  }
});

test('login: non-string or oversized credentials -> 400 VALIDATION, no query sent', async () => {
  const bodies = [
    { login_id: { $gt: '' }, password: 'x' },
    { login_id: 'teacher.demo', password: ['x'] },
    { login_id: 12345, password: 'x' },
    { login_id: 'a'.repeat(129), password: 'x' },
    { login_id: 'teacher.demo', password: 'p'.repeat(1025) },
  ];
  for (const body of bodies) {
    h.pool.reset();
    const r = await post('/api/login', body, { auth: false });
    assert.equal(r.status, 400);
    assert.equal(r.json.code, 'VALIDATION');
    assert.equal(h.pool.log.length, 0);
  }
});

test('lab/start, lab/stop: lab_id must be a positive integer', async () => {
  for (const path of ['/api/lab/start', '/api/lab/stop']) {
    for (const lab_id of ['abc', -1, 1.5, { a: 1 }, '1; DROP TABLE lab_sessions']) {
      h.pool.reset();
      const r = await post(path, { lab_id });
      assert.equal(r.status, 400);
      assert.equal(h.pool.log.length, 0);
    }
    h.pool.reset([{ rows: [{ lab_id: 1 }] }]);
    assert.equal((await post(path, { lab_id: '1' })).status, 200);
    assert.deepEqual(h.pool.log[0].params, [1]);
  }
});

test('time-adjustment: field types validated', async () => {
  const bad = [
    { usn: { x: 1 }, lab_id: 1 },
    { usn: 'U1', lab_id: 'abc' },
    { usn: 'U1', lab_id: 1, new_start_time: 'yesterday' },
    { usn: 'U1', lab_id: 1, reason: { a: 1 } },
    { usn: 'U'.repeat(33), lab_id: 1 },
  ];
  for (const body of bad) {
    h.pool.reset();
    const r = await post('/api/time-adjustment', body);
    assert.equal(r.status, 400, JSON.stringify(body));
    assert.equal(h.pool.log.length, 0);
  }
  h.pool.reset([{ rows: [{ adjustment_id: 1 }] }]);
  const ok = await post('/api/time-adjustment', { usn: 'U1', lab_id: 1, new_start_time: '2099-01-01T10:00:00Z', reason: 'r' });
  assert.equal(ok.status, 200);
});
