'use strict';
// Data access for attendance (tables attendance_records, lab_participations, student_lab_sessions).
// Times are selected as TIMESTAMPTZ (legacy TIMESTAMP columns are in the server time zone), so the
// computation works with exact instants whatever the Node.js time zone is.
class AttendanceRepository {
  #pool;

  constructor({ pool }) {
    this.#pool = pool;
  }

  // «transitional» legacy heuristic for occurrences created before Phase 8 (created_by IS NULL):
  // students whose session overlaps the end of the given occurrence (B7/TD-16, kept for old data only).
  // The caller passes the occurrence it selected, so every attendance query works on the same lab_session_id
  // (formerly this query re-selected "the highest lab_session_id", which could be a newer scheduled or
  // cancelled occurrence).
  async findPresentAtEndOfSession(labSessionId) {
    const result = await this.#pool.query(`
      SELECT DISTINCT s.usn, st.name
      FROM student_lab_sessions s
      JOIN students st ON s.usn = st.usn
      JOIN active_lab_sessions l ON l.lab_session_id = $1
      WHERE s.login_time <= l.end_time AND (s.logout_time >= l.end_time OR s.logout_time IS NULL);
    `, [labSessionId]);
    return result.rows;
  }

  // The most recent occurrence that has started (not cancelled), or null.
  async findLatestStartedOccurrence(now) {
    const result = await this.#pool.query(`
      SELECT lab_session_id, created_by, start_time::TIMESTAMPTZ AS start_time, end_time::TIMESTAMPTZ AS end_time,
             attendance_finalized_at
      FROM active_lab_sessions
      WHERE start_time <= $1::TIMESTAMPTZ AND cancelled_at IS NULL
      ORDER BY start_time DESC, lab_session_id DESC LIMIT 1;
    `, [new Date(now).toISOString()]);
    return result.rows[0] || null;
  }

  async findOccurrence(labSessionId) {
    const result = await this.#pool.query(`
      SELECT lab_session_id, created_by, start_time::TIMESTAMPTZ AS start_time, end_time::TIMESTAMPTZ AS end_time,
             cancelled_at, attendance_finalized_at
      FROM active_lab_sessions WHERE lab_session_id = $1;
    `, [labSessionId]);
    return result.rows[0] || null;
  }

  // Participations of one occurrence with their connections (one row per connection; a participation
  // without connections appears once with NULL connection columns).
  async findParticipationRows(labSessionId) {
    const result = await this.#pool.query(`
      SELECT lp.participation_id, lp.usn, s.name, lp.first_joined_at, lp.last_seen_at AS p_last_seen_at, lp.closed_at,
             sls.student_lab_id, sls.login_time::TIMESTAMPTZ AS login_time, sls.logout_time::TIMESTAMPTZ AS logout_time,
             sls.last_seen_at, sls.close_reason
      FROM lab_participations lp
      JOIN students s ON s.usn = lp.usn
      LEFT JOIN student_lab_sessions sls ON sls.participation_id = lp.participation_id
      WHERE lp.lab_session_id = $1
      ORDER BY lp.usn, sls.login_time;
    `, [labSessionId]);
    return result.rows;
  }

  // Expected cohort (Phase 9B): the active students enrolled in the occurrence's subject; a subject without
  // enrolment, or an occurrence without subject (created before Phase 9), expects all active students.
  async findRoster(labSessionId = null) {
    const result = await this.#pool.query(`
      SELECT st.usn, st.name FROM students st
      WHERE st.is_active = TRUE
        AND (
          NOT EXISTS (
            SELECT 1 FROM active_lab_sessions als JOIN subject_enrollments e ON e.subject_id = als.subject_id
            WHERE als.lab_session_id = $1)
          OR st.usn IN (
            SELECT e.usn FROM active_lab_sessions als JOIN subject_enrollments e ON e.subject_id = als.subject_id
            WHERE als.lab_session_id = $1))
      ORDER BY st.usn;
    `, [labSessionId]);
    return result.rows;
  }

  async findRecords(labSessionId) {
    const result = await this.#pool.query(`
      SELECT ar.usn, s.name, ar.status, ar.connected_seconds, ar.attendance_percent::FLOAT AS attendance_percent, ar.late,
             ar.first_joined_at, ar.last_seen_at, ar.connection_count, ar.policy_id, ar.computed_at
      FROM attendance_records ar JOIN students s ON s.usn = ar.usn
      WHERE ar.lab_session_id = $1
      ORDER BY ar.usn;
    `, [labSessionId]);
    return result.rows;
  }

  // Freezes the records and marks the occurrence finalised, atomically and idempotently (FR-AT-05).
  // Returns false when the occurrence was already finalised (by another run).
  async saveFinal(labSessionId, records, { policyId, computedAt }) {
    const client = await this.#pool.connect();
    try {
      await client.query('BEGIN');
      const mark = await client.query(`
        UPDATE active_lab_sessions SET attendance_finalized_at = $2::TIMESTAMPTZ
        WHERE lab_session_id = $1 AND attendance_finalized_at IS NULL
        RETURNING lab_session_id;
      `, [labSessionId, new Date(computedAt).toISOString()]);
      if (mark.rowCount === 0) { await client.query('ROLLBACK'); return false; }
      for (const r of records) {
        await client.query(`
          INSERT INTO attendance_records (lab_session_id, usn, status, connected_seconds, first_joined_at, last_seen_at,
                                          connection_count, policy_id, computed_at, attendance_percent, late)
          VALUES ($1, $2, $3, $4, $5::TIMESTAMPTZ, $6::TIMESTAMPTZ, $7, $8, $9::TIMESTAMPTZ, $10, $11)
          ON CONFLICT (lab_session_id, usn) DO NOTHING;
        `, [labSessionId, r.usn, r.status, r.connected_seconds, r.first_joined_at, r.last_seen_at, r.connection_count, policyId,
          new Date(computedAt).toISOString(), r.attendance_percent ?? null, r.late ?? null]);
      }
      await client.query('COMMIT');
      return true;
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {});
      throw error;
    } finally {
      client.release();
    }
  }

  // Occurrences of the new lifecycle (created_by set) that ended and were not finalised yet.
  async findEndedToFinalize(now) {
    const result = await this.#pool.query(`
      SELECT lab_session_id FROM active_lab_sessions
      WHERE end_time <= $1::TIMESTAMPTZ AND cancelled_at IS NULL AND attendance_finalized_at IS NULL
        AND created_by IS NOT NULL
      ORDER BY end_time;
    `, [new Date(now).toISOString()]);
    return result.rows.map((r) => r.lab_session_id);
  }

  // FR-HI-04: one row per occurrence the student joined, with the frozen status when available.
  async findStudentHistory(usn) {
    const result = await this.#pool.query(`
      SELECT lp.lab_session_id, als.start_time::TIMESTAMPTZ AS start_time, als.end_time::TIMESTAMPTZ AS end_time,
             lp.participation_id, lp.first_joined_at, ar.status, ar.connected_seconds,
             ar.attendance_percent::FLOAT AS attendance_percent, ar.late,
             als.lab_id, l.lab_name, sub.subject_code, sub.subject_name, t.name AS teacher_name
      FROM lab_participations lp
      JOIN active_lab_sessions als ON als.lab_session_id = lp.lab_session_id
      LEFT JOIN attendance_records ar ON ar.lab_session_id = lp.lab_session_id AND ar.usn = lp.usn
      LEFT JOIN lab_sessions l ON l.lab_id = als.lab_id
      LEFT JOIN subjects sub ON sub.subject_id = als.subject_id
      LEFT JOIN teachers t ON t.teacher_id = als.created_by
      WHERE lp.usn = $1
      ORDER BY als.start_time DESC;
    `, [usn]);
    return result.rows;
  }
}

module.exports = { AttendanceRepository };
