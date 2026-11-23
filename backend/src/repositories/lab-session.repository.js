'use strict';
// Data access for lab occurrences (table active_lab_sessions; domain class LabSession).
// Time handling: start_time/end_time are legacy TIMESTAMP columns in the server time zone (TD-18); every
// application time written to them is cast to TIMESTAMPTZ first (see participation.repository.js).
// Phase 9A: every new occurrence names its laboratory (lab_id -> lab_sessions) and subject (subject_id);
// sessions in different laboratories may run at the same time.

// Serialises "check overlap, then insert" between concurrent start/schedule requests (FR-LM-03).
const START_LOCK_KEY = 74001235;

class LabSessionRepository {
  #pool;

  constructor({ pool }) {
    this.#pool = pool;
  }

  // Plain insert (no checks). $2 is the scheduled start as an ISO string, or NULL for "start now";
  // NOW() is the transaction time, so both COALESCE calls yield the same start.
  async insertOccurrence({ scheduledStart, duration, teacherId = null, labId, subjectId }, client) {
    const executor = client || this.#pool;
    const start = scheduledStart ? new Date(scheduledStart).toISOString() : null;
    const result = await executor.query(`
      INSERT INTO active_lab_sessions (lab_id, subject_id, start_time, end_time, is_active, created_by)
      VALUES ($4, $5, COALESCE($2::TIMESTAMPTZ, NOW()), COALESCE($2::TIMESTAMPTZ, NOW()) + $1::INTERVAL, TRUE, $3)
      RETURNING *;
    `, [`${duration} minutes`, start, teacherId, labId, subjectId]);
    return result.rows[0];
  }

  // Phase 8 (FR-LM-01..03/08), Phase 9A: inserts unless the interval overlaps an occurrence (not cancelled,
  // not ended early) in the SAME laboratory or of the SAME teacher. Returns { session } or
  // { overlap: 'laboratory' | 'teacher' }.
  async insertOccurrenceChecked({ scheduledStart, duration, teacherId, labId, subjectId }) {
    const client = await this.#pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SELECT pg_advisory_xact_lock($1)', [START_LOCK_KEY]);
      const start = scheduledStart ? new Date(scheduledStart).toISOString() : null;
      const overlap = await client.query(`
        SELECT lab_session_id, (lab_id = $3) AS same_lab FROM active_lab_sessions
        WHERE is_active = TRUE AND cancelled_at IS NULL
          AND (lab_id = $3 OR created_by = $4)
          AND start_time < COALESCE($2::TIMESTAMPTZ, NOW()) + $1::INTERVAL
          AND end_time > COALESCE($2::TIMESTAMPTZ, NOW())
        ORDER BY (lab_id = $3) DESC
        LIMIT 1;
      `, [`${duration} minutes`, start, labId, teacherId]);
      if (overlap.rowCount > 0) {
        await client.query('ROLLBACK');
        return { overlap: overlap.rows[0].same_lab ? 'laboratory' : 'teacher' };
      }
      const session = await this.insertOccurrence({ scheduledStart, duration, teacherId, labId, subjectId }, client);
      await client.query('COMMIT');
      return { session };
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {});
      throw error;
    } finally {
      client.release();
    }
  }

  // FR-LM-06: a running occurrence ends now. Returns the updated row or null.
  async endEarly(labSessionId, at) {
    const result = await this.#pool.query(`
      UPDATE active_lab_sessions
      SET end_time = $2::TIMESTAMPTZ, ended_at = $2::TIMESTAMPTZ, is_active = FALSE
      WHERE lab_session_id = $1 AND is_active = TRUE AND cancelled_at IS NULL
        AND start_time <= $2::TIMESTAMPTZ AND end_time > $2::TIMESTAMPTZ
      RETURNING *;
    `, [labSessionId, new Date(at).toISOString()]);
    return result.rows[0] || null;
  }

  // FR-LM-07: a scheduled occurrence is cancelled; its start and end times are not altered.
  async cancel(labSessionId, at) {
    const result = await this.#pool.query(`
      UPDATE active_lab_sessions
      SET cancelled_at = $2::TIMESTAMPTZ, is_active = FALSE
      WHERE lab_session_id = $1 AND is_active = TRUE AND cancelled_at IS NULL AND start_time > $2::TIMESTAMPTZ
      RETURNING *;
    `, [labSessionId, new Date(at).toISOString()]);
    return result.rows[0] || null;
  }

  async findCurrent() {
    const result = await this.#pool.query(`
      SELECT * FROM active_lab_sessions
      WHERE is_active = TRUE
        AND NOW() >= start_time
        AND NOW() <= end_time
      ORDER BY lab_session_id DESC LIMIT 1;
    `);
    return result.rows[0] || null;
  }

  async findNext() {
    const result = await this.#pool.query(`
      SELECT * FROM active_lab_sessions
      WHERE is_active = TRUE
        AND start_time > NOW()
      ORDER BY start_time ASC LIMIT 1;
    `);
    return result.rows[0] || null;
  }

  async findActiveAt(now) {
    if (!now) return this.findCurrent();
    const at = now instanceof Date ? now.toISOString() : new Date(now).toISOString();
    const result = await this.#pool.query(`
      SELECT * FROM active_lab_sessions
      WHERE is_active = TRUE
        AND $1::TIMESTAMPTZ >= start_time
        AND $1::TIMESTAMPTZ <= end_time
      ORDER BY lab_session_id DESC LIMIT 1;
    `, [at]);
    return result.rows[0] || null;
  }

  async findNextAfter(now) {
    if (!now) return this.findNext();
    const at = now instanceof Date ? now.toISOString() : new Date(now).toISOString();
    const result = await this.#pool.query(`
      SELECT * FROM active_lab_sessions
      WHERE is_active = TRUE
        AND start_time > $1::TIMESTAMPTZ
      ORDER BY start_time ASC LIMIT 1;
    `, [at]);
    return result.rows[0] || null;
  }

  // Phase 9A: the teacher's own running occurrence at now (default target of end-lab).
  async findRunningOfTeacher(teacherId, now) {
    const result = await this.#pool.query(`
      SELECT * FROM active_lab_sessions
      WHERE is_active = TRUE AND cancelled_at IS NULL AND created_by = $1
        AND $2::TIMESTAMPTZ >= start_time AND $2::TIMESTAMPTZ <= end_time
      ORDER BY start_time DESC LIMIT 1;
    `, [teacherId, new Date(now).toISOString()]);
    return result.rows[0] || null;
  }

  async findNextOfTeacher(teacherId, now) {
    const result = await this.#pool.query(`
      SELECT * FROM active_lab_sessions
      WHERE is_active = TRUE AND cancelled_at IS NULL AND created_by = $1 AND start_time > $2::TIMESTAMPTZ
      ORDER BY start_time ASC LIMIT 1;
    `, [teacherId, new Date(now).toISOString()]);
    return result.rows[0] || null;
  }

  // Running and upcoming occurrences with names (teacher dashboard, agent lab choice).
  // labId restricts to one laboratory (Lab Assistant); runningOnly drops scheduled ones.
  async listLive(now, { labId = null, runningOnly = false } = {}) {
    const result = await this.#pool.query(`
      SELECT als.lab_session_id, als.lab_id, l.lab_name, als.subject_id, s.subject_code, s.subject_name,
             als.created_by, t.name AS teacher_name,
             als.start_time::TIMESTAMPTZ AS start_time, als.end_time::TIMESTAMPTZ AS end_time,
             (als.start_time <= $1::TIMESTAMPTZ) AS running
      FROM active_lab_sessions als
      LEFT JOIN lab_sessions l ON l.lab_id = als.lab_id
      LEFT JOIN subjects s ON s.subject_id = als.subject_id
      LEFT JOIN teachers t ON t.teacher_id = als.created_by
      WHERE als.is_active = TRUE AND als.cancelled_at IS NULL AND als.end_time >= $1::TIMESTAMPTZ
        AND ($2::INTEGER IS NULL OR als.lab_id = $2)
        AND (NOT $3::BOOLEAN OR als.start_time <= $1::TIMESTAMPTZ)
      ORDER BY als.start_time ASC, als.lab_session_id ASC
      LIMIT 100;
    `, [new Date(now).toISOString(), labId, runningOnly]);
    return result.rows;
  }

  async findById(labSessionId) {
    const result = await this.#pool.query(`
      SELECT als.*, l.lab_name, s.subject_code, s.subject_name, t.name AS teacher_name
      FROM active_lab_sessions als
      LEFT JOIN lab_sessions l ON l.lab_id = als.lab_id
      LEFT JOIN subjects s ON s.subject_id = als.subject_id
      LEFT JOIN teachers t ON t.teacher_id = als.created_by
      WHERE als.lab_session_id = $1;
    `, [labSessionId]);
    return result.rows[0] || null;
  }

  async findEndedNotFinalized(now = new Date()) {
    const at = now instanceof Date ? now.toISOString() : new Date(now).toISOString();
    const result = await this.#pool.query(`
      SELECT * FROM active_lab_sessions
      WHERE end_time <= $1::TIMESTAMPTZ
        AND cancelled_at IS NULL
        AND attendance_finalized_at IS NULL
      ORDER BY end_time ASC;
    `, [at]);
    return result.rows;
  }

  // FR-HI-01: occurrences, newest first, with state, creating teacher and participant count.
  // Times as TIMESTAMPTZ so the client gets exact instants.
  // Phase 9A: with laboratory, subject and duration; labId restricts to one laboratory (Lab Assistant).
  async listOccurrences({ limit = 50, offset = 0, now = new Date(), labId = null } = {}) {
    const result = await this.#pool.query(`
      SELECT als.lab_session_id, als.lab_id, l.lab_name, als.subject_id, sub.subject_code, sub.subject_name,
             round(extract(epoch FROM (als.end_time - als.start_time)) / 60)::int AS duration_minutes,
             als.start_time::TIMESTAMPTZ AS start_time, als.end_time::TIMESTAMPTZ AS end_time,
             als.cancelled_at, als.ended_at, als.attendance_finalized_at, als.created_by,
             t.name AS created_by_name,
             CASE WHEN als.cancelled_at IS NOT NULL THEN 'cancelled'
                  WHEN als.start_time > $3::TIMESTAMPTZ THEN 'scheduled'
                  WHEN als.is_active AND als.end_time >= $3::TIMESTAMPTZ THEN 'active'
                  ELSE 'ended' END AS state,
             (SELECT count(*)::int FROM lab_participations lp WHERE lp.lab_session_id = als.lab_session_id) AS participants,
             -- FR-HI-01: counts of the FROZEN attendance (all zero until the lab is finalised); late_count = late flag
             -- (Phase 9B) or the former LATE status (Phase 8 records)
             COALESCE(ac.present, 0) AS present_count, COALESCE(ac.late, 0) AS late_count,
             COALESCE(ac.partial, 0) AS partial_count, COALESCE(ac.absent, 0) AS absent_count
      FROM active_lab_sessions als
      LEFT JOIN LATERAL (
        SELECT count(*) FILTER (WHERE lower(ar.status) = 'present')::int AS present,
               count(*) FILTER (WHERE lower(ar.status) = 'late' OR ar.late = TRUE)::int AS late,
               count(*) FILTER (WHERE lower(ar.status) = 'partial')::int AS partial,
               count(*) FILTER (WHERE lower(ar.status) = 'absent')::int AS absent
        FROM attendance_records ar WHERE ar.lab_session_id = als.lab_session_id
      ) ac ON TRUE
      LEFT JOIN teachers t ON t.teacher_id = als.created_by
      LEFT JOIN lab_sessions l ON l.lab_id = als.lab_id
      LEFT JOIN subjects sub ON sub.subject_id = als.subject_id
      WHERE ($4::INTEGER IS NULL OR als.lab_id = $4)
      ORDER BY als.start_time DESC, als.lab_session_id DESC
      LIMIT $1 OFFSET $2;
    `, [limit, offset, new Date(now).toISOString(), labId]);
    return result.rows;
  }

  // Used by the legacy student join. KNOWN DEFECT (P2): duplicates the active-window rule of findCurrent.
  async countActiveNow() {
    const result = await this.#pool.query("SELECT COUNT(*) FROM active_lab_sessions WHERE NOW() BETWEEN start_time AND end_time AND is_active = TRUE");
    return parseInt(result.rows[0].count);
  }
}

module.exports = { LabSessionRepository };
