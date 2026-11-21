'use strict';
// Durable queue (FR-ED-02/11): persisted before send, restart recovery with the same ids, torn lines,
// acknowledgement, rejection diagnostics, compaction, batch sizing.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { EventQueue } = require('../src/event-queue');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'labagent-queue-'));
const ev = (n, extra = {}) => ({ event_id: crypto.randomUUID(), type: 'command.executed', seq: n, occurred_at: new Date().toISOString(), data: { command: `cmd ${n}` }, ...extra });

test('events are on disk immediately after enqueue and survive a restart with the same ids', () => {
  const dir = tmp();
  try {
    const q = new EventQueue({ dir });
    assert.deepEqual(q.open(), { recovered: 0, corruptLines: 0 });
    const events = [ev(1), ev(2), ev(3)];
    q.enqueue(events);
    assert.equal(fs.readFileSync(path.join(dir, 'queue.jsonl'), 'utf8').trim().split('\n').length, 3);
    q.acknowledge([events[0].event_id]);
    // "crash": a new instance reads the files
    const q2 = new EventQueue({ dir });
    assert.deepEqual(q2.open(), { recovered: 2, corruptLines: 0 });
    assert.deepEqual(q2.nextBatch(10, 1e6).map((e) => e.event_id), [events[1].event_id, events[2].event_id]);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('a torn last line (crash during append) is skipped; the rest is recovered', () => {
  const dir = tmp();
  try {
    const q = new EventQueue({ dir });
    q.open();
    const a = ev(1);
    q.enqueue([a]);
    fs.appendFileSync(path.join(dir, 'queue.jsonl'), '{"event_id":"half');
    const q2 = new EventQueue({ dir });
    assert.deepEqual(q2.open(), { recovered: 1, corruptLines: 1 });
    assert.equal(q2.nextBatch(10, 1e6)[0].event_id, a.event_id);
    assert.ok(!fs.readFileSync(path.join(dir, 'queue.jsonl'), 'utf8').includes('half'), 'compacted');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('rejected events go to rejected.jsonl with the reason and are not pending any more', () => {
  const dir = tmp();
  try {
    const q = new EventQueue({ dir });
    q.open();
    const [a, b] = [ev(1), ev(2)];
    q.enqueue([a, b]);
    assert.equal(q.reject([{ event_id: a.event_id, reason: 'OUT_OF_WINDOW' }, { event_id: 'unknown', reason: 'X' }]), 1);
    assert.equal(q.pendingCount, 1);
    const line = JSON.parse(fs.readFileSync(path.join(dir, 'rejected.jsonl'), 'utf8').trim());
    assert.deepEqual([line.reason, line.event.event_id], ['OUT_OF_WINDOW', a.event_id]);
    const q2 = new EventQueue({ dir });
    assert.equal(q2.open().recovered, 1);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('compaction keeps only pending events and empties the ack file', () => {
  const dir = tmp();
  try {
    const q = new EventQueue({ dir, compactThreshold: 5 });
    q.open();
    const events = Array.from({ length: 8 }, (_, i) => ev(i));
    q.enqueue(events);
    q.acknowledge(events.slice(0, 5).map((e) => e.event_id));
    const lines = fs.readFileSync(path.join(dir, 'queue.jsonl'), 'utf8').trim().split('\n');
    assert.equal(lines.length, 3);
    assert.equal(fs.readFileSync(path.join(dir, 'acked.txt'), 'utf8'), '');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('nextBatch respects count and byte limits but always returns at least one event', () => {
  const dir = tmp();
  try {
    const q = new EventQueue({ dir });
    q.open();
    const events = [ev(1, { data: { command: 'x'.repeat(5000) } }), ev(2), ev(3), ev(4)];
    q.enqueue(events);
    assert.equal(q.nextBatch(2, 1e6).length, 2);
    assert.equal(q.nextBatch(10, 100).length, 1, 'oversized first event still sent alone');
    const [b1, b2] = events.map((e) => Buffer.byteLength(JSON.stringify(e)) + 1);
    assert.equal(q.nextBatch(10, b1 + b2).length, 2, 'exactly two events fit');
    assert.equal(q.nextBatch(10, b1 + b2 - 1).length, 1);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('queue files are private to the user (POSIX permissions)', { skip: process.platform === 'win32' && 'POSIX modes not enforced on Windows' }, () => {
  const dir = tmp();
  try {
    const q = new EventQueue({ dir: path.join(dir, 'q') });
    q.open();
    q.enqueue([ev(1)]);
    assert.equal(fs.statSync(path.join(dir, 'q', 'queue.jsonl')).mode & 0o777, 0o600);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
