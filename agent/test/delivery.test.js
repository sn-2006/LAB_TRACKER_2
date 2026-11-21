'use strict';
// Delivery worker (FR-ED-03/10/11) and event factory (FR-ED-01, FR-CM-06) with fake API and temp queue.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { EventQueue } = require('../src/event-queue');
const { DeliveryWorker } = require('../src/delivery-worker');
const { EventFactory } = require('../src/event-factory');
const { ApiError } = require('../src/api-client');

function setup(postEvents, opts = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'labagent-deliv-'));
  const queue = new EventQueue({ dir });
  queue.open();
  const calls = [];
  const api = { postEvents: async (events) => { calls.push(events.map((e) => e.event_id)); return postEvents(events, calls.length); } };
  const worker = new DeliveryWorker({ queue, apiClient: api, retryMinMs: 10, retryMaxMs: 80, idleMs: 10, random: () => 0.5, ...opts });
  const factory = new EventFactory({ connectionId: 1 });
  const cleanup = () => fs.rmSync(dir, { recursive: true, force: true });
  return { queue, worker, factory, calls, cleanup };
}
const cmd = (f, n) => f.createCommandEvent({ command: `c${n}`, cwd: '.', exitCode: 0, historyId: n, shell: 'bash' }, { text: `c${n}`, redacted: false });

test('factory: unique ids, increasing seq, corrected time, window enforced, file events without content', () => {
  let t = Date.parse('2026-11-22T10:00:00Z');
  const f = new EventFactory({ connectionId: 9, clockOffsetMs: 5000, now: () => t, windowStart: '2026-11-22T10:00:00Z', windowEnd: '2026-11-22T11:00:00Z' });
  const a = cmd(f, 1);
  const b = cmd(f, 2);
  assert.notEqual(a.event_id, b.event_id);
  assert.match(a.event_id, /^[0-9a-f-]{36}$/);
  assert.deepEqual([a.seq, b.seq], [1, 2]);
  assert.equal(a.occurred_at, '2026-11-22T10:00:05.000Z');
  assert.equal(a.agent_clock_raw, '2026-11-22T10:00:00.000Z');
  const fe = f.createFileEvent({ type: 'modified', path: 'a.c', size: 3, sha256: 'f'.repeat(64), binary: false, content: 'leak' });
  assert.deepEqual(Object.keys(fe.data).sort(), ['binary', 'path', 'sha256', 'size']);
  t = Date.parse('2026-11-22T11:00:00Z');
  assert.equal(cmd(f, 3), null, 'after lab end (corrected) -> dropped');
  t = Date.parse('2026-11-22T09:59:00Z');
  assert.equal(cmd(f, 4), null, 'before window -> dropped');
});

test('accepted and duplicate events are acknowledged; rejected moved to diagnostics', async () => {
  const s = setup((events) => ({ accepted: [events[0].event_id], duplicate: [events[1].event_id], rejected: [{ event_id: events[2].event_id, reason: 'OUT_OF_WINDOW' }] }));
  try {
    s.queue.enqueue([cmd(s.factory, 1), cmd(s.factory, 2), cmd(s.factory, 3)]);
    assert.equal(await s.worker.deliverOnce(), 'sent');
    assert.equal(s.queue.pendingCount, 0);
    assert.ok(fs.readFileSync(path.join(s.queue.dir, 'rejected.jsonl'), 'utf8').includes('OUT_OF_WINDOW'));
  } finally { s.cleanup(); }
});

test('retryable failures back off exponentially (capped) and the same ids are resent', async () => {
  let fail = 3;
  const s = setup((events) => {
    if (fail-- > 0) throw new ApiError('retryable', 'down');
    return { accepted: events.map((e) => e.event_id), duplicate: [], rejected: [] };
  });
  try {
    const delays = [];
    s.worker.on('retry', ({ delayMs }) => delays.push(delayMs));
    s.queue.enqueue([cmd(s.factory, 1)]);
    s.worker.start();
    await new Promise((r) => setTimeout(r, 400));
    await s.worker.stop();
    assert.deepEqual(delays, [8, 15, 30], 'equal jitter: base/2 + 0.5*base/2 for bases 10, 20, 40');
    assert.equal(s.calls.length, 4);
    assert.ok(s.calls.every((c) => c[0] === s.calls[0][0]), 'same event id every time');
    assert.equal(s.queue.pendingCount, 0);
  } finally { s.cleanup(); }
});

test('backoff is capped at retryMaxMs and honours Retry-After', () => {
  const s = setup(() => ({}));
  try {
    const d = [];
    for (let i = 0; i < 6; i++) d.push(s.worker.nextDelay(null));
    assert.ok(d.every((x) => x <= 80));
    assert.equal(s.worker.nextDelay({ retryAfterMs: 70 }), 70);
  } finally { s.cleanup(); }
});

test('401 stops delivery and keeps the events queued', async () => {
  const s = setup(() => { throw new ApiError('auth', 'revoked', { status: 401, code: 'REVOKED' }); });
  try {
    const revoked = new Promise((r) => s.worker.once('revoked', r));
    s.queue.enqueue([cmd(s.factory, 1), cmd(s.factory, 2)]);
    s.worker.start();
    const err = await revoked;
    assert.equal(err.code, 'REVOKED');
    assert.equal(s.worker.running, false);
    assert.equal(s.queue.pendingCount, 2);
  } finally { s.cleanup(); }
});

test('a batch the server refuses is split; a single refused event is set aside (no poison loop)', async () => {
  const s = setup((events) => {
    if (events.some((e) => e.data.command === 'c2')) throw new ApiError('fatal', 'too large', { status: 413 });
    return { accepted: events.map((e) => e.event_id), duplicate: [], rejected: [] };
  });
  try {
    s.queue.enqueue([cmd(s.factory, 1), cmd(s.factory, 2), cmd(s.factory, 3), cmd(s.factory, 4)]);
    for (let i = 0; i < 10 && !s.queue.isEmpty; i++) await s.worker.deliverOnce();
    assert.equal(s.queue.pendingCount, 0);
    assert.ok(fs.readFileSync(path.join(s.queue.dir, 'rejected.jsonl'), 'utf8').includes('BATCH_REFUSED_413'));
  } finally { s.cleanup(); }
});

test('flush delivers everything within the timeout, or reports false', async () => {
  const ok = setup((events) => ({ accepted: events.map((e) => e.event_id), duplicate: [], rejected: [] }), { maxCount: 2 });
  const down = setup(() => { throw new ApiError('retryable', 'down'); });
  try {
    ok.queue.enqueue([1, 2, 3, 4, 5].map((n) => cmd(ok.factory, n)));
    assert.equal(await ok.worker.flush(1000), true);
    down.queue.enqueue([cmd(down.factory, 1)]);
    const t0 = Date.now();
    assert.equal(await down.worker.flush(150), false);
    assert.ok(Date.now() - t0 < 1000);
    assert.equal(down.queue.pendingCount, 1);
  } finally { ok.cleanup(); down.cleanup(); }
});
