'use strict';
// AttendanceService.computeRecords (pure; FR-AT-01..04, OD-01/03/06): policy thresholds, union of
// reconnections, stale time, provisional window, roster and sorting. No database.
// Phase 9B: the default policy is now PercentageAttendancePolicy (attendance-percentage.test.js); these tests
// keep covering the Phase 8 ThresholdAttendancePolicy, injected explicitly (records frozen with it remain).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { AttendanceService } = require('../../src/services/attendance.service');
const { ThresholdAttendancePolicy } = require('../../src/domain/attendance/threshold-attendance-policy');

const T0 = Date.parse('2026-11-23T09:00:00.000Z');
const at = (min) => new Date(T0 + min * 60000).toISOString();
const occurrence = { lab_session_id: 7, start_time: at(0), end_time: at(100) }; // 100-minute lab

function svc(config = {}) {
  const c = { attendancePresentPercent: 75, attendanceLateMinutes: 10, reconnectGraceSeconds: 300, ...config };
  const policy = new ThresholdAttendancePolicy({ presentPercent: c.attendancePresentPercent, lateMinutes: c.attendanceLateMinutes, countStale: c.attendanceCountStale === true });
  return new AttendanceService({ attendanceRepo: {}, config: c, policy });
}
// One row per connection (repository shape of findParticipationRows).
const conn = (usn, id, from, to, { open = false, lastSeen = to, reason = 'AGENT_LOGOUT', firstJoin = from, pid = `p-${usn}` } = {}) => ({
  usn, name: `Name ${usn}`, participation_id: pid, first_joined_at: at(firstJoin), p_last_seen_at: at(lastSeen), closed_at: null,
  student_lab_id: id, login_time: at(from), logout_time: open ? null : at(to), last_seen_at: at(lastSeen), close_reason: open ? null : reason,
});
const statusOf = (records) => Object.fromEntries(records.map((r) => [r.usn, r.status]));

test('present / late / partial / absent at the 75 % and 10-minute thresholds', () => {
  const rows = [
    conn('A', 1, 0, 100),   // whole lab -> present
    conn('B', 2, 11, 100),  // joined 11 min late, 89 % -> late
    conn('C', 3, 10, 100),  // exactly at the late boundary, 90 % -> present (late means AFTER start + 10 min)
    conn('D', 4, 0, 74),    // 74 % -> partial
    conn('E', 5, 25, 100),  // exactly 75 % but late -> late
  ];
  const roster = ['A', 'B', 'C', 'D', 'E', 'F'].map((usn) => ({ usn, name: `Name ${usn}` }));
  const r = svc().computeRecords({ occurrence, rows, roster, until: at(200) });
  assert.deepEqual(statusOf(r), { A: 'present', B: 'late', C: 'present', D: 'partial', E: 'late', F: 'absent' });
  assert.deepEqual(r.find((x) => x.usn === 'F'), { usn: 'F', name: 'Name F', status: 'absent', connected_seconds: 0, attendance_percent: 0, late: false, first_joined_at: null, last_seen_at: null, connection_count: 0 });
  assert.equal(r.find((x) => x.usn === 'A').connected_seconds, 6000);
});

test('reconnections are a union: overlapping connections are counted once, gaps are not counted', () => {
  const rows = [
    conn('A', 1, 0, 50, { reason: 'SUPERSEDED' }),
    conn('A', 2, 40, 100), // overlaps 40..50
    conn('B', 3, 0, 40, { reason: 'HEARTBEAT_TIMEOUT' }),
    conn('B', 4, 70, 100, { firstJoin: 0 }), // 30-minute gap
  ];
  const r = svc().computeRecords({ occurrence, rows, roster: [], until: at(100) });
  const a = r.find((x) => x.usn === 'A');
  assert.deepEqual([a.connected_seconds, a.connection_count, a.status], [6000, 2, 'present']);
  const b = r.find((x) => x.usn === 'B');
  assert.deepEqual([b.connected_seconds, b.status], [70 * 60, 'partial']);
});

test('time outside the lab window is clipped', () => {
  const rows = [conn('A', 1, -30, 130, { firstJoin: -30 })];
  const r = svc().computeRecords({ occurrence, rows, roster: [], until: at(200) });
  assert.equal(r[0].connected_seconds, 6000);
  assert.equal(r[0].status, 'present');
});

test('OD-03: stale (silent) time counts only with ATTENDANCE_COUNT_STALE, bounded by the grace period', () => {
  // Open connection silent since minute 70 (no logout yet); evaluated at minute 100.
  const rows = [conn('A', 1, 0, 70, { open: true, lastSeen: 70 })];
  const off = svc().computeRecords({ occurrence, rows, roster: [], until: at(100) });
  assert.deepEqual([off[0].connected_seconds, off[0].status], [70 * 60, 'partial']);
  const on = svc({ attendanceCountStale: true }).computeRecords({ occurrence, rows, roster: [], until: at(100) });
  assert.deepEqual([on[0].connected_seconds, on[0].status], [75 * 60, 'present'], 'plus 5 minutes of grace');
});

test('provisional window: a running lab is judged against start .. now', () => {
  const rows = [conn('A', 1, 0, 30, { open: true, lastSeen: 30 }), conn('B', 2, 20, 30, { open: true, lastSeen: 30 })];
  const r = svc().computeRecords({ occurrence, rows, roster: [], until: at(30) });
  assert.deepEqual(statusOf(r), { A: 'present', B: 'partial' });
});

test('participants missing from the roster are included; output sorted by USN; roster names used', () => {
  const rows = [conn('Z', 1, 0, 100), conn('B', 2, 0, 100)];
  const roster = [{ usn: 'M', name: 'Mira' }, { usn: 'B', name: 'Bilal' }];
  const r = svc().computeRecords({ occurrence, rows, roster, until: at(100) });
  assert.deepEqual(r.map((x) => [x.usn, x.name, x.status]), [['B', 'Bilal', 'present'], ['M', 'Mira', 'absent'], ['Z', 'Name Z', 'present']]);
});

test('a participation without connection rows has zero connected time (partial, not absent)', () => {
  const rows = [{ ...conn('A', null, 0, 0), student_lab_id: null }];
  const r = svc().computeRecords({ occurrence, rows, roster: [], until: at(100) });
  assert.deepEqual([r[0].connected_seconds, r[0].connection_count, r[0].status], [0, 0, 'partial']);
});

test('configured thresholds are honoured (50 %, 0 late minutes)', () => {
  const rows = [conn('A', 1, 0, 55), conn('B', 2, 1, 100)];
  const r = svc({ attendancePresentPercent: 50, attendanceLateMinutes: 0 }).computeRecords({ occurrence, rows, roster: [], until: at(100) });
  assert.deepEqual(statusOf(r), { A: 'present', B: 'late' });
});
