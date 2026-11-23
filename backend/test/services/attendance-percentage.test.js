'use strict';
// Phase 9B attendance policy (PercentageAttendancePolicy via AttendanceService.computeRecords; pure):
//   present >= 75 %, partial >= 25 % and < 75 %, absent < 25 % or never joined; % of the ACTUAL duration;
//   reconnections accumulate, disconnected time does not count, late is a separate indicator.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { AttendanceService } = require('../../src/services/attendance.service');
const { PercentageAttendancePolicy } = require('../../src/domain/attendance/percentage-attendance-policy');
const { TimeInterval } = require('../../src/domain/value-objects/time-interval');
const { parseConfig } = require('../../src/config');

const T0 = Date.parse('2026-11-23T09:00:00.000Z');
const atS = (sec) => new Date(T0 + sec * 1000).toISOString();
const at = (min) => atS(min * 60);
const occurrence = { lab_session_id: 7, start_time: at(0), end_time: at(100) }; // 100 min: 1 % = 60 s

const svc = (config = {}) => new AttendanceService({ attendanceRepo: {}, config: { reconnectGraceSeconds: 300, ...config } });
const conn = (usn, id, fromSec, toSec, { open = false, lastSeenSec = toSec, firstJoinSec = fromSec } = {}) => ({
  usn, name: `N-${usn}`, participation_id: `p-${usn}`, first_joined_at: atS(firstJoinSec), p_last_seen_at: atS(lastSeenSec), closed_at: null,
  student_lab_id: id, login_time: atS(fromSec), logout_time: open ? null : atS(toSec), last_seen_at: atS(lastSeenSec),
  close_reason: open ? null : 'STUDENT_EXIT',
});
const run = (rows, { roster = [], until = at(100), config } = {}) => svc(config).computeRecords({ occurrence, rows, roster, until });
const by = (records) => Object.fromEntries(records.map((r) => [r.usn, r]));
const M = 60;

test('exact boundaries: 0 %, 25 %, 75 %, 100 % and one second either side', () => {
  const r = by(run([
    conn('P100', 1, 0, 100 * M),             // 100 %
    conn('P75', 2, 0, 75 * M),               // 75 %     -> present
    conn('P75m', 3, 0, 75 * M - 1),          // 74.98 %  -> partial
    conn('P25', 4, 0, 25 * M),               // 25 %     -> partial
    conn('P25m', 5, 0, 25 * M - 1),          // 24.98 %  -> absent
    conn('P0', 6, 0, 0),                     // joined, 0 seconds -> absent
  ], { roster: [{ usn: 'NEVER', name: 'Never' }] }));
  assert.deepEqual(Object.fromEntries(Object.entries(r).map(([k, v]) => [k, [v.status, v.attendance_percent]])), {
    NEVER: ['absent', 0], P0: ['absent', 0], P100: ['present', 100], P25: ['partial', 25], P25m: ['absent', 24.98],
    P75: ['present', 75], P75m: ['partial', 74.98],
  });
  assert.equal(r.NEVER.connection_count, 0);
  assert.equal(Object.values(r).some((x) => x.status === 'late'), false, 'late is never a status');
});

test('reconnections accumulate; disconnected gaps do not count; overlaps count once', () => {
  const r = by(run([
    conn('A', 1, 0, 20 * M), conn('A', 2, 40 * M, 70 * M),             // 20 + 30 = 50 min (gap 20..40 not counted)
    conn('B', 3, 0, 40 * M), conn('B', 4, 30 * M, 80 * M),             // union 0..80 = 80 min
    conn('C', 5, 0, 10 * M), conn('C', 6, 20 * M, 30 * M), conn('C', 7, 90 * M, 95 * M), // 25 min exactly
  ]));
  assert.deepEqual([r.A.connected_seconds, r.A.attendance_percent, r.A.status, r.A.connection_count], [50 * M, 50, 'partial', 2]);
  assert.deepEqual([r.B.connected_seconds, r.B.status], [80 * M, 'present']);
  assert.deepEqual([r.C.connected_seconds, r.C.status, r.C.connection_count], [25 * M, 'partial', 3]);
});

test('late is a separate indicator: a late student with >= 75 % is present and late', () => {
  const r = by(run([
    conn('LATE', 1, 11 * M, 100 * M),       // joins 11 min late, 89 %
    conn('EDGE', 2, 10 * M, 100 * M),       // exactly 10 min: not late
    conn('LATEP', 3, 60 * M, 100 * M),      // 40 %, late
  ]));
  assert.deepEqual([r.LATE.status, r.LATE.late], ['present', true]);
  assert.deepEqual([r.EDGE.status, r.EDGE.late], ['present', false]);
  assert.deepEqual([r.LATEP.status, r.LATEP.late], ['partial', true]);
});

test('actual duration: a lab ended early is measured over its real length; provisional over start .. now', () => {
  const early = { ...occurrence, end_time: at(40) };                     // teacher ended after 40 min
  const r = by(svc().computeRecords({ occurrence: early, rows: [conn('A', 1, 0, 30 * M)], roster: [], until: at(200) }));
  assert.deepEqual([r.A.attendance_percent, r.A.status], [75, 'present']);
  const prov = by(svc().computeRecords({ occurrence, rows: [conn('A', 1, 0, 20 * M, { open: true, lastSeenSec: 20 * M })], roster: [], until: at(20) }));
  assert.deepEqual([prov.A.attendance_percent, prov.A.status], [100, 'present']);
});

test('stale grace rule preserved: silent time counts only with ATTENDANCE_COUNT_STALE, at most the grace period', () => {
  const rows = [conn('A', 1, 0, 70 * M, { open: true, lastSeenSec: 70 * M })];
  assert.deepEqual([by(run(rows)).A.attendance_percent, by(run(rows)).A.status], [70, 'partial']);
  const on = by(run(rows, { config: { attendanceCountStale: true } })).A;
  assert.deepEqual([on.attendance_percent, on.status], [75, 'present']);
});

test('expected cohort: every roster student gets a record; participants outside the roster are kept', () => {
  const r = run([conn('X', 1, 0, 100 * M)], { roster: [{ usn: 'A', name: 'A' }, { usn: 'B', name: 'B' }] });
  assert.deepEqual(r.map((x) => [x.usn, x.status]), [['A', 'absent'], ['B', 'absent'], ['X', 'present']]);
});

test('configured thresholds and policy id; invalid configuration refused', () => {
  const r = by(run([conn('A', 1, 0, 50 * M), conn('B', 2, 0, 10 * M)], { config: { attendancePresentPercent: 50, attendancePartialPercent: 10 } }));
  assert.deepEqual([r.A.status, r.B.status], ['present', 'partial']);
  assert.equal(svc().policyId, 'percent:v1:75:25:10:nostale');
  assert.throws(() => new PercentageAttendancePolicy({ presentPercent: 50, partialPercent: 60 }), /INVALID_PARTIAL_PERCENT/);
  assert.throws(() => parseConfig({ JWT_SECRET: 'x'.repeat(40), ATTENDANCE_PRESENT_PERCENT: '50', ATTENDANCE_PARTIAL_PERCENT: '60' }), /must not exceed/);
  assert.equal(parseConfig({ JWT_SECRET: 'x'.repeat(40) }).attendancePartialPercent, 25);
});

test('percent(): two decimals, capped at 100, zero-length window safe', () => {
  const w = new TimeInterval(new Date(T0), new Date(T0 + 3000 * 1000));
  assert.equal(PercentageAttendancePolicy.percent(1000, w), 33.33);
  assert.equal(PercentageAttendancePolicy.percent(5000, w), 100);
  assert.equal(PercentageAttendancePolicy.percent(-5, w), 0);
});
