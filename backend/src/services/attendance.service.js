'use strict';
// Attendance (design class: AttendanceService; act-attendance-computation.puml; FR-AT-01..07).
// - Connected time = union of the participation's connection intervals inside the lab window
//   (domain Participation.connectedSeconds); time while "stale" counts only if ATTENDANCE_COUNT_STALE (OD-03).
// - Status by the Strategy AttendancePolicy. Phase 9B default: PercentageAttendancePolicy
//   (present >= ATTENDANCE_PRESENT_PERCENT, partial >= ATTENDANCE_PARTIAL_PERCENT, else absent; attendance %
//   of the ACTUAL session duration; late = separate flag after ATTENDANCE_LATE_MINUTES). The Phase 8
//   ThresholdAttendancePolicy remains injectable; records frozen with it keep their status and policy_id.
// - Roster (expected cohort): students enrolled in the session's subject, else all active students, plus
//   anyone who participated.
// - Provisional while the lab runs (window = start .. now); frozen into attendance_records when it ends
//   (window = start .. end), by the teacher end and by the expiry run (FR-AT-05).
// - Occurrences created before Phase 8 (created_by IS NULL) keep the legacy "present at end" result.
const { Participation } = require('../domain/participation');
const { Connection } = require('../domain/connection');
const { TimeInterval } = require('../domain/value-objects/time-interval');
const { PercentageAttendancePolicy } = require('../domain/attendance/percentage-attendance-policy');

const iso = (d) => (d ? new Date(d).toISOString() : null);

class AttendanceService {
  #repo;
  #policy;
  #config;
  #clock;

  constructor({ attendanceRepo, config = {}, policy = null, clock = () => new Date() }) {
    this.#repo = attendanceRepo;
    this.#config = config;
    this.#policy = policy || new PercentageAttendancePolicy({
      presentPercent: config.attendancePresentPercent ?? 75,
      partialPercent: config.attendancePartialPercent ?? 25,
      lateMinutes: config.attendanceLateMinutes ?? 10,
      countStale: config.attendanceCountStale === true,
    });
    this.#clock = clock;
  }

  get policyId() { return this.#policy.getPolicyId(); }

  // Pure computation from repository rows. Returns records sorted by USN.
  computeRecords({ occurrence, rows, roster, until }) {
    const start = new Date(occurrence.start_time);
    const end = new Date(Math.min(new Date(occurrence.end_time).getTime(), new Date(until).getTime()));
    // At least one second long. connectedSeconds() is whole seconds, so very short labs (a few seconds)
    // are biased down by up to one second; negligible for real labs (minutes).
    const window = new TimeInterval(start, new Date(Math.max(end.getTime(), start.getTime() + 1000)));
    const byUsn = new Map();
    for (const r of rows) {
      if (!byUsn.has(r.usn)) byUsn.set(r.usn, { name: r.name, participation: r, connections: [] });
      if (r.student_lab_id) {
        byUsn.get(r.usn).connections.push(new Connection({
          connectionId: r.student_lab_id, loginTime: r.login_time, logoutTime: r.logout_time,
          lastSeenAt: r.last_seen_at || r.login_time, closeReason: r.close_reason,
        }));
      }
    }
    const people = new Map(roster.map((s) => [s.usn, s.name]));
    for (const [usn, p] of byUsn) if (!people.has(usn)) people.set(usn, p.name);

    const countStale = this.#policy.countStale === true;
    const grace = this.#config.reconnectGraceSeconds || 300;
    const records = [];
    for (const [usn, name] of [...people].sort((a, b) => a[0].localeCompare(b[0]))) {
      const entry = byUsn.get(usn);
      if (!entry) {
        records.push({ usn, name, status: 'absent', connected_seconds: 0, attendance_percent: 0, late: false, first_joined_at: null, last_seen_at: null, connection_count: 0 });
        continue;
      }
      const participation = new Participation({
        participationId: entry.participation.participation_id, firstJoinedAt: entry.participation.first_joined_at,
        lastSeenAt: entry.participation.p_last_seen_at, closedAt: entry.participation.closed_at, connections: entry.connections,
      });
      const connectedSeconds = participation.connectedSeconds(window, countStale, grace, until);
      const input = { hasParticipation: true, connectedSeconds, sessionWindow: window, firstJoinedAt: participation.firstJoinedAt };
      const status = this.#policy.classify(input);
      // Late indicator: policies without one (Phase 8 threshold) report it through the LATE status only.
      const late = typeof this.#policy.isLate === 'function' ? this.#policy.isLate(input) : String(status) === 'LATE';
      records.push({
        usn, name, status: String(status).toLowerCase(), connected_seconds: connectedSeconds,
        attendance_percent: PercentageAttendancePolicy.percent(connectedSeconds, window), late,
        first_joined_at: iso(participation.firstJoinedAt), last_seen_at: iso(participation.lastSeenAt),
        connection_count: participation.connectionCount,
      });
    }
    return records;
  }

  async #compute(occurrence, until) {
    const [rows, roster] = await Promise.all([this.#repo.findParticipationRows(occurrence.lab_session_id), this.#repo.findRoster(occurrence.lab_session_id)]);
    return this.computeRecords({ occurrence, rows, roster, until });
  }

  // GET /api/labs/:id/attendance -> { final, policy_id, records } or null when the occurrence does not exist.
  async getAttendance(labSessionId, now = this.#clock()) {
    const occurrence = await this.#repo.findOccurrence(labSessionId);
    if (!occurrence) return null;
    if (occurrence.attendance_finalized_at) {
      const records = await this.#repo.findRecords(labSessionId);
      return {
        final: true,
        policy_id: records[0] ? records[0].policy_id : this.policyId,
        records: records.map(({ policy_id, computed_at, ...r }) => ({ ...r, first_joined_at: iso(r.first_joined_at), last_seen_at: iso(r.last_seen_at) })),
      };
    }
    if (new Date(occurrence.start_time) > new Date(now) || occurrence.cancelled_at) {
      return { final: false, policy_id: this.policyId, records: [] };
    }
    return { final: false, policy_id: this.policyId, records: await this.#compute(occurrence, now) };
  }

  // Freezes the attendance of an ended Phase 8 occurrence (idempotent). Returns true when it froze it now.
  async finalize(labSessionId, now = this.#clock()) {
    const occurrence = await this.#repo.findOccurrence(labSessionId);
    if (!occurrence || occurrence.created_by === null || occurrence.attendance_finalized_at || occurrence.cancelled_at) return false;
    if (new Date(occurrence.end_time) > new Date(now)) return false;
    const records = await this.#compute(occurrence, occurrence.end_time);
    return this.#repo.saveFinal(labSessionId, records, { policyId: this.policyId, computedAt: now });
  }

  // Expiry run: freezes every ended Phase 8 occurrence that is not final yet. Returns the count.
  async finalizeEnded(now = this.#clock()) {
    let n = 0;
    for (const id of await this.#repo.findEndedToFinalize(now)) if (await this.finalize(id, now)) n++;
    return n;
  }

  // GET /api/attendance (dashboard contract: array with usn and name, now also status and times).
  // Latest started occurrence; legacy heuristic for occurrences created before Phase 8.
  async getLatestAttendance(now = this.#clock()) {
    // One selection: every query below uses occurrence.lab_session_id.
    const occurrence = await this.#repo.findLatestStartedOccurrence(now);
    if (!occurrence) return [];
    if (occurrence.created_by === null) return this.#repo.findPresentAtEndOfSession(occurrence.lab_session_id);
    const result = await this.getAttendance(occurrence.lab_session_id, now);
    return result ? result.records.map((r) => ({ ...r, lab_session_id: occurrence.lab_session_id, final: result.final })) : [];
  }

  // FR-HI-04
  getStudentHistory(usn) { return this.#repo.findStudentHistory(usn); }
}

module.exports = { AttendanceService };
