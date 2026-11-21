'use strict';
// Data access for lab occurrences (table active_lab_sessions; domain class LabSession).
// Phase 3: SQL moved character-for-character from the former server.js.
class LabSessionRepository {
  #pool;

  constructor({ pool }) {
    this.#pool = pool;
  }

  // KNOWN DEFECT (B1, B2-B4): lab_id fixed to 1, no overlap/duration business rules — Phase 6.
  // P4-3 (S9 fixed): fully parameterised. $2 is the scheduled start as an ISO string, or NULL for
  // "start now"; NOW() is the transaction time, so both COALESCE calls yield the same start.
  // `duration` is a validated positive integer (minutes); `scheduledStart` a valid Date or null.
  async insertOccurrence({ scheduledStart, duration }) {
    const start = scheduledStart ? new Date(scheduledStart).toISOString() : null;
    const result = await this.#pool.query(`
      INSERT INTO active_lab_sessions (lab_id, start_time, end_time, is_active)
      VALUES (1, COALESCE($2::TIMESTAMPTZ, NOW()), COALESCE($2::TIMESTAMPTZ, NOW()) + $1::INTERVAL, TRUE)
      RETURNING *;
    `, [`${duration} minutes`, start]);
    return result.rows[0];
  }

  // KNOWN DEFECT (B5): also rewrites end_time of scheduled (future) rows — Phase 6.
  async endRunningOrScheduled() {
    const result = await this.#pool.query(`
      UPDATE active_lab_sessions
      SET is_active = FALSE, end_time = NOW()
      WHERE is_active = TRUE AND end_time > NOW()
      RETURNING *;
    `);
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

  async findById(labSessionId) {
    const result = await this.#pool.query(`
      SELECT * FROM active_lab_sessions
      WHERE lab_session_id = $1;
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

  // Used by the legacy student join. KNOWN DEFECT (P2): duplicates the active-window rule of findCurrent — Phase 6.
  async countActiveNow() {
    const result = await this.#pool.query("SELECT COUNT(*) FROM active_lab_sessions WHERE NOW() BETWEEN start_time AND end_time AND is_active = TRUE");
    return parseInt(result.rows[0].count);
  }
}

module.exports = { LabSessionRepository };
