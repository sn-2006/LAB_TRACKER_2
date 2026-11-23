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
  // Phase 9A: start-lab needs a laboratory and a subject; tests that are not about them send ids 1/1.
  const payload = path === '/api/start-lab' && body && typeof body === 'object' && !Array.isArray(body) ? { lab_id: 1, subject_id: 1, ...body } : body;
  const res = await fetch(h.baseUrl + path, { method: 'POST', headers, body: JSON.stringify(payload) });
  return { status: res.status, json: await res.json().catch(() => null) };
}

const row = { lab_session_id: 9, lab_id: 1, start_time: '2099-01-01T10:00:00.000Z', end_time: '2099-01-01T11:00:00.000Z', is_active: true };
// Phase 9A: laboratory + subject lookups, then (Phase 8) advisory lock, overlap check, insert in one transaction.
const labRow = { lab_id: 1, lab_name: 'CSE Lab 1', in_service: true };
const subjectRow = { subject_id: 1, subject_code: 'OS', subject_name: 'Operating Systems', is_active: true };
const startScript = (insertRow) => [{ rows: [labRow] }, { rows: [subjectRow] }, { rows: [{}] }, { rows: [], rowCount: 0 }, { rows: [insertRow] }];
const insertQuery = () => h.pool.log.find((q) => q.text.startsWith('INSERT INTO active_lab_sessions'));

test('start-lab: invalid duration -> 400 VALIDATION, no query sent', async () => {
  for (const duration of ['abc', -5, '0', 1.5, '1e3', 100001, { a: 1 }, [60], true]) {
    h.pool.reset();
    const r = await post('/api/start-lab', { duration });
    assert.equal(r.status, 400, JSON.stringify(duration));
    assert.equal(r.json.code, 'VALIDATION');
    assert.equal(h.pool.log.length, 0);
  }
});

test('start-lab: duration above MAX_LAB_MINUTES (480) -> 400 INVALID_DURATION, no query sent (FR-LM-03)', async () => {
  for (const duration of [481, 1441]) {
    h.pool.reset();
    const r = await post('/api/start-lab', { duration });
    assert.equal(r.status, 400);
    assert.equal(r.json.code, 'INVALID_DURATION');
    assert.equal(h.pool.log.length, 0);
  }
  h.pool.reset(startScript(row));
  assert.equal((await post('/api/start-lab', { duration: 480, scheduled_start: '2099-01-01T10:00:00Z' })).status, 200, '480 allowed');
});

test('Phase 9A start-lab: missing or invalid lab_id / subject_id -> 400 VALIDATION, no query sent', async () => {
  for (const extra of [{ lab_id: null }, { subject_id: null }, { lab_id: 'x' }, { subject_id: 0 }, { lab_id: -1 }, { subject_id: 1.5 }]) {
    h.pool.reset();
    const r = await post('/api/start-lab', { duration: 30, ...extra });
    assert.equal(r.status, 400, JSON.stringify(extra));
    assert.equal(r.json.code, 'VALIDATION');
    assert.equal(h.pool.log.length, 0);
  }
});

test('Phase 9A start-lab: unknown / out-of-service laboratory, unknown / inactive subject are refused before any insert', async () => {
  const cases = [
    [[{ rows: [] }, { rows: [subjectRow] }], 404, 'LAB_NOT_FOUND'],
    [[{ rows: [{ ...labRow, in_service: false }] }, { rows: [subjectRow] }], 409, 'LAB_NOT_IN_SERVICE'],
    [[{ rows: [labRow] }, { rows: [] }], 404, 'SUBJECT_NOT_FOUND'],
    [[{ rows: [labRow] }, { rows: [{ ...subjectRow, is_active: false }] }], 409, 'SUBJECT_INACTIVE'],
  ];
  for (const [script, status, code] of cases) {
    h.pool.reset(script);
    const r = await post('/api/start-lab', { duration: 30 });
    assert.deepEqual([r.status, r.json.code], [status, code]);
    assert.equal(insertQuery(), undefined);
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
    h.pool.reset(startScript(row));
    const r = await post('/api/start-lab', { duration });
    assert.equal(r.status, 200);
    assert.deepEqual(insertQuery().params, ['60 minutes', null, 1, 1, 1], 'duration, start, creating teacher, laboratory, subject');
  }
});

test('start-lab SQL is fully parameterised; the start value travels as a parameter', async () => {
  h.pool.reset(startScript(row));
  const r = await post('/api/start-lab', { duration: 30, scheduled_start: '2099-01-01T15:30:00+05:30' });
  assert.equal(r.status, 200);
  assert.equal(r.json.status, 'scheduled');
  const q = insertQuery();
  assert.ok(!q.text.includes('2099'), 'value must not be interpolated into SQL text');
  assert.match(q.text, /COALESCE\(\$2::TIMESTAMPTZ, NOW\(\)\)/);
  assert.deepEqual(q.params, ['30 minutes', '2099-01-01T10:00:00.000Z', 1, 1, 1]);
  for (const other of h.pool.log) assert.ok(!other.text.includes('2099'), 'no interpolation in any query');
});

test('start-lab: empty/null scheduled_start means "start now" (unchanged)', async () => {
  for (const scheduled_start of [null, '']) {
    h.pool.reset(startScript({ ...row, start_time: new Date(Date.now() - 1000).toISOString() }));
    const r = await post('/api/start-lab', { duration: 30, scheduled_start });
    assert.equal(r.status, 200);
    assert.equal(r.json.status, 'active');
    assert.equal(insertQuery().params[1], null);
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
