'use strict';
// AttendancePolicy strategies (pat-strategy.puml); FR-AT-02/03, OD-01 (thresholds pending).
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const {
  ThresholdAttendancePolicy, PresentAtEndPolicy, AttendancePolicy, AttendanceRecord, AttendanceStatus, TimeInterval,
} = require('../../src/domain');

const T = (hm) => new Date(`2026-11-20T${hm}:00.000Z`);
const sessionWindow = new TimeInterval(T('10:00'), T('12:00')); // 120 min
const input = (o) => ({ hasParticipation: true, connectedSeconds: 120 * 60, sessionWindow, firstJoinedAt: T('10:00'), connectedAtEnd: true, ...o });

// Contract test (LSP): every strategy accepts the same input and returns a valid status and a stable id.
for (const make of [() => new ThresholdAttendancePolicy(), () => new PresentAtEndPolicy()]) {
  const policy = make();
  describe(`contract: ${policy.constructor.name}`, () => {
    test('is an AttendancePolicy', () => assert.ok(policy instanceof AttendancePolicy));
    test('returns a valid AttendanceStatus for any input', () => {
      for (const i of [input(), input({ hasParticipation: false }), input({ connectedSeconds: 0, connectedAtEnd: false })]) {
        assert.ok(Object.values(AttendanceStatus).includes(policy.classify(i)));
      }
    });
    test('no participation -> ABSENT', () => assert.equal(policy.classify(input({ hasParticipation: false })), AttendanceStatus.ABSENT));
    test('getPolicyId is stable', () => assert.equal(policy.getPolicyId(), make().getPolicyId()));
  });
}

test('AttendancePolicy itself cannot be instantiated', () => {
  assert.throws(() => new AttendancePolicy(), (e) => e.code === 'ABSTRACT_CLASS');
});

test('threshold: below presentPercent -> PARTIAL', () => {
  assert.equal(new ThresholdAttendancePolicy().classify(input({ connectedSeconds: 89 * 60 })), AttendanceStatus.PARTIAL);
});

test('threshold: exactly 75 % -> PRESENT (boundary inclusive)', () => {
  assert.equal(new ThresholdAttendancePolicy().classify(input({ connectedSeconds: 90 * 60 })), AttendanceStatus.PRESENT);
});

test('threshold: join exactly at start + lateMinutes -> PRESENT; one second later -> LATE', () => {
  const p = new ThresholdAttendancePolicy();
  assert.equal(p.classify(input({ firstJoinedAt: T('10:10') })), AttendanceStatus.PRESENT);
  assert.equal(p.classify(input({ firstJoinedAt: new Date(T('10:10').getTime() + 1000) })), AttendanceStatus.LATE);
});

test('threshold: configurable values change the outcome (OD-01 pending)', () => {
  const strict = new ThresholdAttendancePolicy({ presentPercent: 95, lateMinutes: 0 });
  assert.equal(strict.classify(input({ connectedSeconds: 110 * 60 })), AttendanceStatus.PARTIAL);
  assert.equal(strict.classify(input({ firstJoinedAt: T('10:01') })), AttendanceStatus.LATE);
  assert.equal(strict.getPolicyId(), 'threshold:v1:95:0:nostale');
});

test('threshold: invalid configuration is rejected', () => {
  assert.throws(() => new ThresholdAttendancePolicy({ presentPercent: 120 }), (e) => e.code === 'INVALID_PRESENT_PERCENT');
  assert.throws(() => new ThresholdAttendancePolicy({ lateMinutes: -1 }), (e) => e.code === 'INVALID_LATE_MINUTES');
});

test('threshold: default policy id records the pending defaults', () => {
  assert.equal(new ThresholdAttendancePolicy().getPolicyId(), 'threshold:v1:75:10:nostale');
  assert.equal(new ThresholdAttendancePolicy({ countStale: true }).countStale, true);
});

test('present-at-end reproduces the existing rule', () => {
  const p = new PresentAtEndPolicy();
  assert.equal(p.classify(input({ connectedAtEnd: true, connectedSeconds: 60 })), AttendanceStatus.PRESENT);
  assert.equal(p.classify(input({ connectedAtEnd: false })), AttendanceStatus.ABSENT);
});

test('AttendanceRecord is immutable and validates its fields', () => {
  const r = new AttendanceRecord({ labSessionId: 42, usn: '1XX24CS901', status: 'PRESENT', connectedSeconds: 5400, policyId: 'threshold:v1:75:10:nostale', computedAt: T('12:01') });
  assert.throws(() => { r.status = 'ABSENT'; }, TypeError);
  assert.throws(() => new AttendanceRecord({ status: 'HERE', connectedSeconds: 0, policyId: 'x', computedAt: T('12:00') }), (e) => e.code === 'INVALID_ATTENDANCE_STATUS');
  assert.throws(() => new AttendanceRecord({ status: 'ABSENT', connectedSeconds: -1, policyId: 'x', computedAt: T('12:00') }), (e) => e.code === 'INVALID_CONNECTED_SECONDS');
});
