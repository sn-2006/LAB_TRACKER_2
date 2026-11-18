'use strict';
// Connection state chart with grace period (stm-connection.puml); FR-PC-05..08, FR-PC-13, COR C1.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { Connection, ConnectionState, CloseReason } = require('../../src/domain');

const T = (hms) => new Date(`2026-11-20T${hms}.000Z`);
const conn = () => new Connection({ connectionId: 12, loginTime: T('10:00:00') });

test('new connection is ACTIVE and open; lastSeenAt defaults to loginTime', () => {
  const c = conn();
  assert.equal(c.getState(T('10:00:10'), 30), ConnectionState.ACTIVE);
  assert.equal(c.isOpen(), true);
  assert.deepEqual(c.lastSeenAt, T('10:00:00'));
});

test('still ACTIVE at exactly staleSeconds of silence; STALE just after (strict >)', () => {
  const c = conn();
  assert.equal(c.getState(T('10:00:30'), 30), ConnectionState.ACTIVE);
  assert.equal(c.getState(new Date(T('10:00:30').getTime() + 1), 30), ConnectionState.STALE);
});

test('heartbeat brings a STALE connection back to ACTIVE (same connection, FR-PC-07)', () => {
  const c = conn();
  assert.equal(c.getState(T('10:02:00'), 30), ConnectionState.STALE);
  c.recordHeartbeat(T('10:02:00'));
  assert.equal(c.getState(T('10:02:05'), 30), ConnectionState.ACTIVE);
});

test('an out-of-order (older) heartbeat does not move lastSeenAt backwards', () => {
  const c = conn();
  c.recordHeartbeat(T('10:05:00'));
  c.recordHeartbeat(T('10:04:00'));
  assert.deepEqual(c.lastSeenAt, T('10:05:00'));
});

test('close sets logout time and reason; state CLOSED (FR-PC-08, FR-PC-13)', () => {
  const c = conn();
  c.close(CloseReason.HEARTBEAT_TIMEOUT, T('10:10:00'));
  assert.equal(c.getState(T('10:20:00')), ConnectionState.CLOSED);
  assert.deepEqual([c.logoutTime, c.closeReason], [T('10:10:00'), CloseReason.HEARTBEAT_TIMEOUT]);
});

test('closing twice or heartbeating a closed connection throws CONNECTION_CLOSED', () => {
  const c = conn();
  c.close(CloseReason.STUDENT_EXIT, T('10:10:00'));
  assert.throws(() => c.close(CloseReason.STUDENT_EXIT, T('10:11:00')), (e) => e.code === 'CONNECTION_CLOSED');
  assert.throws(() => c.recordHeartbeat(T('10:11:00')), (e) => e.code === 'CONNECTION_CLOSED');
});

test('close rejects unknown reasons and times before login', () => {
  assert.throws(() => conn().close('BECAUSE', T('10:10:00')), (e) => e.code === 'INVALID_CLOSE_REASON');
  assert.throws(() => conn().close(CloseReason.STUDENT_EXIT, T('09:00:00')), (e) => e.code === 'INVALID_INTERVAL');
});

test('getInterval: open connection ends at lastSeenAt; closed one at logout time', () => {
  const open = conn();
  open.recordHeartbeat(T('10:20:00'));
  assert.equal(open.getInterval().seconds(), 1200);
  const closed = conn();
  closed.close(CloseReason.LAB_ENDED, T('10:30:00'));
  assert.equal(closed.getInterval().seconds(), 1800);
});
