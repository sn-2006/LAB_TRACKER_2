'use strict';
// LabSession state chart (stm-lab-session.puml); FR-LM-03/04/06/07, FR-PC-10, FR-AT-05.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { LabSession, LabSessionState } = require('../../src/domain');

const T = (hhmm) => new Date(`2026-11-20T${hhmm}:00.000Z`);
const lab = (extra = {}) => new LabSession({ labSessionId: 42, startTime: T('10:00'), endTime: T('12:00'), ...extra });
const code = (c) => (e) => e.code === c;

test('rejects endTime not after startTime', () => {
  assert.throws(() => new LabSession({ startTime: T('10:00'), endTime: T('10:00') }), code('INVALID_INTERVAL'));
});

test('getState: SCHEDULED before start', () => {
  assert.equal(lab().getState(T('09:59')), LabSessionState.SCHEDULED);
});

test('getState: ACTIVE exactly at start (time-driven activation, FR-LM-04)', () => {
  assert.equal(lab().getState(T('10:00')), LabSessionState.ACTIVE);
});

test('getState: ACTIVE in the middle, ENDED exactly at end and after', () => {
  const s = lab();
  assert.equal(s.getState(T('11:00')), LabSessionState.ACTIVE);
  assert.equal(s.getState(T('12:00')), LabSessionState.ENDED);
  assert.equal(s.getState(T('13:00')), LabSessionState.ENDED);
});

test('getState: CANCELLED wins over time', () => {
  assert.equal(lab({ cancelledAt: T('09:00') }).getState(T('11:00')), LabSessionState.CANCELLED);
});

test('isActiveAt mirrors ACTIVE state', () => {
  assert.equal(lab().isActiveAt(T('10:30')), true);
  assert.equal(lab().isActiveAt(T('09:30')), false);
});

test('isEndingAt: true only within the warning period before the end', () => {
  const s = lab();
  assert.equal(s.isEndingAt(T('11:57'), 120), false);
  assert.equal(s.isEndingAt(T('11:58'), 120), true);
  assert.equal(s.isEndingAt(T('12:00'), 120), false); // already ENDED
});

test('overlaps: touching occurrences do not overlap; crossing ones do (FR-LM-03)', () => {
  const s = lab();
  assert.equal(s.overlaps(new LabSession({ startTime: T('12:00'), endTime: T('13:00') })), false);
  assert.equal(s.overlaps(new LabSession({ startTime: T('11:30'), endTime: T('13:00') })), true);
});

test('endEarly: only when ACTIVE; sets endTime and endedAt; state becomes ENDED (FR-LM-06)', () => {
  const s = lab();
  s.endEarly(T('11:00'));
  assert.deepEqual([s.endTime, s.endedAt], [T('11:00'), T('11:00')]);
  assert.equal(s.getState(T('11:00')), LabSessionState.ENDED);
});

test('endEarly on a SCHEDULED or ENDED occurrence throws LAB_NOT_ACTIVE', () => {
  assert.throws(() => lab().endEarly(T('09:00')), code('LAB_NOT_ACTIVE'));
  assert.throws(() => lab().endEarly(T('12:30')), code('LAB_NOT_ACTIVE'));
});

test('cancel: only when SCHEDULED; start and end unchanged (FR-LM-07, fixes B5)', () => {
  const s = lab();
  s.cancel(T('09:00'));
  assert.deepEqual([s.startTime, s.endTime, s.cancelledAt], [T('10:00'), T('12:00'), T('09:00')]);
  assert.equal(s.getState(T('09:00')), LabSessionState.CANCELLED);
});

test('cancel on an ACTIVE occurrence throws LAB_NOT_SCHEDULED', () => {
  assert.throws(() => lab().cancel(T('10:30')), code('LAB_NOT_SCHEDULED'));
});

test('markAttendanceFinalized: requires ENDED and is idempotent (FR-AT-05)', () => {
  const s = lab();
  assert.throws(() => s.markAttendanceFinalized(T('11:00')), code('LAB_NOT_ENDED'));
  s.markAttendanceFinalized(T('12:01'));
  s.markAttendanceFinalized(T('12:05'));
  assert.deepEqual(s.attendanceFinalizedAt, T('12:01'));
});

test('getWindow returns the occurrence interval', () => {
  assert.equal(lab().getWindow().seconds(), 7200);
});
