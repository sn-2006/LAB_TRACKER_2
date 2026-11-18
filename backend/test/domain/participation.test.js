'use strict';
// Participation (reconnect + connected time); FR-PC-03/04/09, FR-AT-01/07, act-attendance-computation.puml.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { Participation, TimeInterval, CloseReason, ClientInfo, ConnectionState } = require('../../src/domain');

const T = (hm) => new Date(`2026-11-20T${hm}:00.000Z`);
const window = new TimeInterval(T('10:00'), T('12:00'));
const client = new ClientInfo({ platform: 'linux', shell: 'bash', agentVersion: '1.0.0' });

function joined(at) {
  const p = new Participation({ participationId: 7, firstJoinedAt: at });
  p.openConnection(client, at);
  return p;
}

test('openConnection creates the first open connection', () => {
  const p = joined(T('10:03'));
  assert.equal(p.connectionCount, 1);
  assert.equal(p.getOpenConnection().isOpen(), true);
});

test('re-join supersedes the previous open connection; participation is reused (FR-PC-03/04)', () => {
  const p = joined(T('10:03'));
  const first = p.getOpenConnection();
  const second = p.openConnection(client, T('10:21'));
  assert.equal(first.closeReason, CloseReason.SUPERSEDED);
  assert.deepEqual(first.logoutTime, T('10:21'));
  assert.equal(p.getOpenConnection(), second);
  assert.equal(p.connectionCount, 2);
  assert.equal(p.participationId, 7);
});

test('stale connection does not affect the participation (FR-PC-09)', () => {
  const p = joined(T('10:00'));
  assert.equal(p.getOpenConnection().getState(T('10:30'), 30), ConnectionState.STALE);
  assert.equal(p.isOpen(), true);
});

test('connectedSeconds: one connection with heartbeats until 11:30 -> 90 min', () => {
  const p = joined(T('10:00'));
  p.recordHeartbeat(T('11:30'));
  assert.equal(p.connectedSeconds(window), 90 * 60);
});

test('connectedSeconds: reconnect gap is not counted', () => {
  const p = joined(T('10:00'));
  p.getOpenConnection().close(CloseReason.STUDENT_EXIT, T('10:20'));
  p.openConnection(client, T('10:30'));
  p.recordHeartbeat(T('11:00'));
  assert.equal(p.connectedSeconds(window), (20 + 30) * 60);
});

test('connectedSeconds: superseded overlap is counted once', () => {
  const p = joined(T('10:00'));
  p.recordHeartbeat(T('10:40'));
  p.openConnection(client, T('10:40'));      // supersedes at 10:40, no overlap
  p.recordHeartbeat(T('11:00'));
  assert.equal(p.connectedSeconds(window), 60 * 60);
});

test('connectedSeconds: clipped to the session window', () => {
  const p = joined(T('09:30'));
  p.recordHeartbeat(T('12:30'));
  assert.equal(p.connectedSeconds(window), 120 * 60);
});

test('connectedSeconds: stale tail excluded by default, included up to grace when countStale (FR-AT-07)', () => {
  const p = joined(T('10:00'));
  p.recordHeartbeat(T('10:30'));             // silent afterwards; now = 11:00
  assert.equal(p.connectedSeconds(window, false, 300, T('11:00')), 30 * 60);
  assert.equal(p.connectedSeconds(window, true, 300, T('11:00')), 35 * 60);
});

test('connectedSeconds: timed-out connection gets the grace span only when countStale', () => {
  const p = joined(T('10:00'));
  p.recordHeartbeat(T('10:30'));
  p.getOpenConnection().close(CloseReason.HEARTBEAT_TIMEOUT, T('10:30'));
  assert.equal(p.connectedSeconds(window, false, 300, T('12:00')), 30 * 60);
  assert.equal(p.connectedSeconds(window, true, 300, T('12:00')), 35 * 60);
});

test('close at lab end closes the open connection with the given reason; joining afterwards fails', () => {
  const p = joined(T('10:00'));
  p.close(T('12:00'), CloseReason.TEACHER_ENDED);
  assert.equal(p.isOpen(), false);
  assert.equal(p.connections[0].closeReason, CloseReason.TEACHER_ENDED);
  assert.throws(() => p.openConnection(client, T('12:01')), (e) => e.code === 'PARTICIPATION_CLOSED');
});

test('recordHeartbeat without an open connection throws NO_OPEN_CONNECTION', () => {
  const p = new Participation({ firstJoinedAt: T('10:00') });
  assert.throws(() => p.recordHeartbeat(T('10:05')), (e) => e.code === 'NO_OPEN_CONNECTION');
});
