'use strict';
// Data access for Lab Assistant accounts and their laboratory-scoped views (Phase 9C).
// Every query of a laboratory view takes the laboratory id from the caller (LabAssistantService), which
// takes it from the database record of the authenticated assistant, never from the request.

class LabAssistantRepository {
  #pool;

  constructor({ pool }) {
    this.#pool = pool;
  }

  async findByLoginIdForAuth(loginId) {
    const result = await this.#pool.query(`
      SELECT assistant_id, login_id, name, password_hash, lab_id, is_active
      FROM lab_assistants WHERE lower(login_id) = lower($1);
    `, [loginId]);
    return result.rows[0] || null;
  }

  // Current state of an assistant (checked on every request: deactivation and reassignment take effect
  // immediately, whatever the token says).
  async findActiveById(assistantId) {
    const result = await this.#pool.query(`
      SELECT a.assistant_id, a.login_id, a.name, a.lab_id
      FROM lab_assistants a WHERE a.assistant_id = $1 AND a.is_active = TRUE;
    `, [assistantId]);
    return result.rows[0] || null;
  }

  async list() {
    const result = await this.#pool.query(`
      SELECT a.assistant_id, a.login_id, a.name, a.email, a.lab_id, l.lab_name, a.is_active, (a.password_hash IS NOT NULL) AS has_password
      FROM lab_assistants a LEFT JOIN lab_sessions l ON l.lab_id = a.lab_id
      ORDER BY a.is_active DESC, lower(a.login_id);
    `);
    return result.rows;
  }

  async create({ loginId, name, email = null, labId }) {
    const result = await this.#pool.query(`
      INSERT INTO lab_assistants (login_id, name, email, lab_id) VALUES ($1, $2, $3, $4)
      RETURNING assistant_id, login_id, name, email, lab_id, is_active;
    `, [loginId, name, email, labId]);
    return result.rows[0];
  }

  // Moves an assistant to another laboratory (the target must not have another active assistant:
  // the partial unique index raises 23505 otherwise).
  async assign(assistantId, labId) {
    const result = await this.#pool.query(`
      UPDATE lab_assistants SET lab_id = $2 WHERE assistant_id = $1
      RETURNING assistant_id, login_id, name, lab_id, is_active;
    `, [assistantId, labId]);
    return result.rows[0] || null;
  }

  async setActive(assistantId, active) {
    const result = await this.#pool.query(`
      UPDATE lab_assistants SET is_active = $2 WHERE assistant_id = $1
      RETURNING assistant_id, login_id, name, lab_id, is_active;
    `, [assistantId, active]);
    return result.rows[0] || null;
  }

  // ---- laboratory-scoped views ----

  // Subjects conducted in the laboratory (non-cancelled sessions), with session count and last date.
  async listSubjectsConducted(labId) {
    const result = await this.#pool.query(`
      SELECT s.subject_id, s.subject_code, s.subject_name, count(*)::int AS sessions,
             max(als.start_time)::TIMESTAMPTZ AS last_session_at
      FROM active_lab_sessions als JOIN subjects s ON s.subject_id = als.subject_id
      WHERE als.lab_id = $1 AND als.cancelled_at IS NULL
      GROUP BY s.subject_id, s.subject_code, s.subject_name
      ORDER BY max(als.start_time) DESC;
    `, [labId]);
    return result.rows;
  }

  // Workstations of the laboratory's running sessions: one row per participation with its newest connection.
  async listWorkstations(labId, now) {
    const result = await this.#pool.query(`
      SELECT lp.participation_id, lp.lab_session_id, lp.usn, st.name, lp.first_joined_at,
             c.student_lab_id AS connection_id, c.client_host, c.client_platform, c.agent_version,
             c.login_time::TIMESTAMPTZ AS login_time, c.logout_time::TIMESTAMPTZ AS logout_time,
             COALESCE(c.last_seen_at, c.login_time::TIMESTAMPTZ) AS last_seen_at, c.close_reason
      FROM active_lab_sessions als
      JOIN lab_participations lp ON lp.lab_session_id = als.lab_session_id
      JOIN students st ON st.usn = lp.usn
      LEFT JOIN LATERAL (
        SELECT * FROM student_lab_sessions sls WHERE sls.participation_id = lp.participation_id
        ORDER BY sls.login_time DESC LIMIT 1
      ) c ON TRUE
      WHERE als.lab_id = $1 AND als.is_active = TRUE AND als.cancelled_at IS NULL
        AND $2::TIMESTAMPTZ BETWEEN als.start_time AND als.end_time
      ORDER BY lp.usn;
    `, [labId, new Date(now).toISOString()]);
    return result.rows;
  }

  // Latest agent event received for the laboratory's running sessions, and monitoring gaps in the last hour.
  async eventActivity(labId, now) {
    const result = await this.#pool.query(`
      WITH parts AS (
        SELECT lp.participation_id FROM active_lab_sessions als
        JOIN lab_participations lp ON lp.lab_session_id = als.lab_session_id
        WHERE als.lab_id = $1 AND als.is_active = TRUE AND als.cancelled_at IS NULL
          AND $2::TIMESTAMPTZ BETWEEN als.start_time AND als.end_time
      )
      SELECT
        GREATEST(
          (SELECT max(received_at) FROM activity_logs WHERE participation_id IN (SELECT participation_id FROM parts)),
          (SELECT max(received_at) FROM file_snapshots WHERE participation_id IN (SELECT participation_id FROM parts))
        ) AS last_event_at,
        (SELECT count(*)::int FROM activity_logs WHERE participation_id IN (SELECT participation_id FROM parts)
           AND event_type = 'monitor.gap' AND received_at >= $2::TIMESTAMPTZ - INTERVAL '1 hour') AS gaps_last_hour;
    `, [labId, new Date(now).toISOString()]);
    return result.rows[0];
  }
}

module.exports = { LabAssistantRepository };
