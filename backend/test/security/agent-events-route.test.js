'use strict';
// Phase 7: POST /api/agent/events at the HTTP level (fake pool): authentication, batch limits, binding
// to the token, per-event outcome lists.
const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const { startApp } = require('../../test-support/app-under-test');

const openConn = { rows: [{ student_lab_id: 101, participation_id: 1, usn: '1XX24CS001', login_time: new Date(), logout_time: null, last_seen_at: new Date(), close_reason: null }], rowCount: 1 };
const context = (extra = {}) => ({ rows: [{ connection_id: 101, participation_id: 1, usn: '1XX24CS001', lab_session_id: 1,
  first_joined_at: new Date(Date.now() - 600000), lab_start: new Date(Date.now() - 600000), lab_end: new Date(Date.now() + 3600000), ...extra }], rowCount: 1 });
const ev = (extra = {}) => ({ event_id: crypto.randomUUID(), type: 'command.executed', seq: 1, occurred_at: new Date().toISOString(),
  data: { command: 'ls -la', cwd: '.', exit_code: 0, shell: 'bash', history_id: 3 }, ...extra });

let h;
before(async () => { h = await startApp({ EVENT_BATCH_MAX_COUNT: '3', EVENT_BATCH_MAX_BYTES: '16384' }); });
after(async () => { await h.close(); });
beforeEach(() => { h.pool.reset(); h.logs.length = 0; });

const post = (body, token = h.studentToken({ connection_id: 101, participation_id: 1 }), raw) => fetch(h.baseUrl + '/api/agent/events', {
  method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
  body: raw !== undefined ? raw : JSON.stringify(body),
});

test('requires a student token bound to an open connection', async () => {
  assert.equal((await post({ events: [] }, null)).status, 401);
  assert.equal((await post({ events: [] }, h.teacherToken())).status, 403);
  h.pool.reset([{ rows: [{ ...openConn.rows[0], logout_time: new Date(), close_reason: 'SUPERSEDED' }], rowCount: 1 }]);
  const revoked = await post({ events: [ev()] });
  assert.equal(revoked.status, 401);
  assert.equal((await revoked.json()).close_reason, 'superseded');
});

test('body must contain an events array', async () => {
  for (const body of [{}, { events: 'x' }, { events: { a: 1 } }]) {
    h.pool.reset([openConn]);
    const res = await post(body);
    assert.equal(res.status, 400);
  }
});

test('too many events or too many bytes -> 413 BATCH_TOO_LARGE, nothing stored', async () => {
  h.pool.reset([openConn]);
  const many = await post({ events: [ev(), ev(), ev(), ev()] });
  assert.equal(many.status, 413);
  assert.equal((await many.json()).code, 'BATCH_TOO_LARGE');
  const big = await post({ events: [ev({ data: { command: 'x'.repeat(20000), shell: 'bash' } })] });
  assert.equal(big.status, 413);
  assert.equal((await big.json()).code, 'BATCH_TOO_LARGE');
  assert.equal(h.pool.log.filter((q) => q.text.startsWith('INSERT')).length, 0);
});

test('accepted / duplicate / rejected lists; identity from the token, not the body', async () => {
  const good = ev();
  const dupInBatch = { ...good };
  const forged = ev({ participation_id: 999, connection_id: 999, usn: 'SOMEONE_ELSE' });
  const late = ev({ occurred_at: new Date(Date.now() + 2 * 3600000).toISOString() });
  h.pool.reset([
    openConn,                                               // middleware
    context(),                                              // ingestion context
    { rows: [], rowCount: 0 },                              // already-stored lookup
    { rows: [{ event_id: good.event_id }], rowCount: 1 },   // insert good
    { rows: [{ event_id: forged.event_id }], rowCount: 1 }, // insert forged (stored under the token's binding)
  ]);
  const ok = await post({ events: [good, forged, late] });
  assert.equal(ok.status, 200);
  const body = await ok.json();
  assert.deepEqual(body.accepted, [good.event_id, forged.event_id]);
  assert.deepEqual(body.rejected, [{ event_id: late.event_id, reason: 'OUT_OF_WINDOW' }]);
  const inserts = h.pool.log.filter((q) => q.text.startsWith('INSERT INTO activity_logs'));
  assert.equal(inserts.length, 2);
  for (const q of inserts) assert.deepEqual([q.params[2], q.params[3]], [101, 1], 'connection and participation from the token');

  h.pool.reset([openConn, context(), { rows: [{ id: good.event_id }], rowCount: 1 }]);
  const again = await post({ events: [good, dupInBatch] });
  const b2 = await again.json();
  assert.deepEqual([b2.accepted, b2.duplicate], [[], [good.event_id, good.event_id]]);
});

test('a token whose participation does not match the connection is refused', async () => {
  h.pool.reset([openConn, context({ participation_id: 2 })]);
  const res = await post({ events: [ev()] });
  assert.equal(res.status, 401);
  assert.equal((await res.json()).code, 'REVOKED');
});

test('the log records counts only, never command text', async () => {
  const e = ev({ data: { command: 'mysql -psecretpassword123', shell: 'bash', redacted: false } });
  h.pool.reset([openConn, context(), { rows: [], rowCount: 0 }, { rows: [{ event_id: e.event_id }], rowCount: 1 }]);
  await post({ events: [e] });
  const entry = h.logs.find((x) => x.event === 'agent.events');
  assert.deepEqual([entry.accepted, entry.duplicate, entry.rejected], [1, 0, 0]);
  assert.ok(!JSON.stringify(h.logs).includes('secretpassword123'));
});
