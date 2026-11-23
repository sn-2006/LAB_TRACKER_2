'use strict';
// Data access for participations and connections (tables lab_participations, student_lab_sessions).
// Implements change groups D and E (FR-PC-01..09, FR-AT-01).

// Time handling: student_lab_sessions.login_time / logout_time are legacy TIMESTAMP columns (no time zone,
// TD-18), written by the legacy code with NOW(), i.e. in the server time zone. PostgreSQL silently ignores
// the offset of an ISO string written to such a column, so every application timestamp written to them is
// cast to TIMESTAMPTZ first; PostgreSQL then converts it to the server time zone like NOW() (Phase 7 fix of
// a Phase 6 defect that shifted agent connection times by the UTC offset).
// Monotonic times (Phase 8): concurrent requests take their timestamp before waiting for a lock, so a
// later-served request may carry an earlier time; last_seen_at and logout_time never move backwards
// (GREATEST), which also keeps the CHECK lab_participations_time_order satisfied (NFR-REL-08).
const JOIN_LOCK_NAMESPACE = 74001236;

class ParticipationRepository {
  #pool;

  constructor({ pool }) {
    this.#pool = pool;
  }

  async withTransaction(work) {
    if (typeof this.#pool.connect !== 'function') {
      return work(this.#pool);
    }
    const client = await this.#pool.connect();
    try {
      await client.query('BEGIN');
      const result = await work(client);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      try {
        await client.query('ROLLBACK');
      } catch (_) {
        // preserve original error
      }
      throw error;
    } finally {
      if (typeof client.release === 'function') {
        client.release();
      }
    }
  }

  // Phase 8 (NFR-REL-08): serialises concurrent joins of the SAME student for the rest of the transaction
  // (two-key advisory lock: project namespace + hash of the USN). Other students are not blocked.
  async lockStudent(usn, client) {
    const executor = client || this.#pool;
    await executor.query('SELECT pg_advisory_xact_lock($1, hashtext($2))', [JOIN_LOCK_NAMESPACE, usn]);
  }

  // Finds existing participation or creates a new one for (lab_session_id, usn).
  // Returns { participation, resumed: boolean }.
  // Phase 9A: the occurrences (among labSessionIds) in which the student already participates.
  async findSessionsWithParticipation(usn, labSessionIds) {
    const result = await this.#pool.query(
      'SELECT lab_session_id FROM lab_participations WHERE usn = $1 AND lab_session_id = ANY($2::INTEGER[])',
      [usn, labSessionIds]
    );
    return result.rows.map((r) => r.lab_session_id);
  }

  async findOrCreate({ labSessionId, usn, now = new Date() }, client) {
    const executor = client || this.#pool;
    const nowIso = now instanceof Date ? now.toISOString() : new Date(now).toISOString();

    const existing = await executor.query(
      'SELECT * FROM lab_participations WHERE lab_session_id = $1 AND usn = $2',
      [labSessionId, usn]
    );

    if (existing.rowCount > 0) {
      const updated = await executor.query(
        'UPDATE lab_participations SET last_seen_at = GREATEST(last_seen_at, $1::TIMESTAMPTZ) WHERE participation_id = $2 RETURNING *',
        [nowIso, existing.rows[0].participation_id]
      );
      return { participation: updated.rows[0], resumed: true };
    }

    const inserted = await executor.query(`
      INSERT INTO lab_participations (lab_session_id, usn, first_joined_at, last_seen_at)
      VALUES ($1, $2, $3, $3)
      ON CONFLICT (lab_session_id, usn) DO UPDATE
        SET last_seen_at = GREATEST(lab_participations.last_seen_at, EXCLUDED.last_seen_at)
      RETURNING *;
    `, [labSessionId, usn, nowIso]);

    const row = inserted.rows[0];
    const firstJoinedMs = new Date(row.first_joined_at).getTime();
    const nowMs = new Date(nowIso).getTime();
    // If first_joined_at is older than ~1 second ago, it was created earlier (resumed)
    const resumed = firstJoinedMs < (nowMs - 1000);
    return { participation: row, resumed };
  }

  // Closes any currently open connection of this student (e.g. SUPERSEDED on rejoin).
  async closeOpenConnectionsOf(usn, reason = 'SUPERSEDED', now = new Date(), client) {
    const executor = client || this.#pool;
    const nowIso = now instanceof Date ? now.toISOString() : new Date(now).toISOString();
    const result = await executor.query(`
      UPDATE student_lab_sessions
      SET logout_time = GREATEST($1::TIMESTAMPTZ, login_time::TIMESTAMPTZ), close_reason = $2
      WHERE usn = $3 AND logout_time IS NULL
      RETURNING student_lab_id;
    `, [nowIso, reason, usn]);
    return result.rowCount;
  }

  // Inserts a new connection in student_lab_sessions.
  async insertConnection({ participationId, usn, labId = 1, clientInfo = {}, now = new Date() }, client) {
    const executor = client || this.#pool;
    const nowIso = now instanceof Date ? now.toISOString() : new Date(now).toISOString();
    const platform = (clientInfo && clientInfo.platform) || null;
    const host = (clientInfo && (clientInfo.hostname || clientInfo.host)) || null;
    const version = (clientInfo && (clientInfo.agent_version || clientInfo.agentVersion)) || null;

    const result = await executor.query(`
      INSERT INTO student_lab_sessions (
        participation_id, usn, lab_id, login_time, last_seen_at,
        client_platform, client_host, agent_version
      )
      VALUES ($1, $2, $3, $4::TIMESTAMPTZ, $5, $6, $7, $8)
      RETURNING *;
    `, [participationId, usn, labId, nowIso, nowIso, platform, host, version]);

    return result.rows[0];
  }

  // Touches last_seen_at for connection and its parent participation. Returns updated connection or null if closed.
  // With `notBefore` (now - RECONNECT_GRACE_SECONDS; server-authoritative grace, FR-PC-07/08): a connection
  // silent since before the cutoff is NOT revived; the same statement closes it as HEARTBEAT_TIMEOUT with
  // logout_time = last seen time (both parts see one snapshot; their conditions are mutually exclusive).
  async touchConnection(connectionId, now = new Date(), client, { notBefore } = {}) {
    const executor = client || this.#pool;
    const nowIso = now instanceof Date ? now.toISOString() : new Date(now).toISOString();

    const result = notBefore === undefined
      ? await executor.query(`
      UPDATE student_lab_sessions
      SET last_seen_at = GREATEST(last_seen_at, $1::TIMESTAMPTZ)
      WHERE student_lab_id = $2 AND logout_time IS NULL
      RETURNING *;
    `, [nowIso, connectionId])
      : await executor.query(`
      WITH expired AS (
        UPDATE student_lab_sessions
        SET logout_time = COALESCE(last_seen_at, login_time), close_reason = 'HEARTBEAT_TIMEOUT'
        WHERE student_lab_id = $2 AND logout_time IS NULL
          AND COALESCE(last_seen_at, login_time) < $3::TIMESTAMPTZ
        RETURNING student_lab_id
      )
      UPDATE student_lab_sessions
      SET last_seen_at = GREATEST(last_seen_at, $1::TIMESTAMPTZ)
      WHERE student_lab_id = $2 AND logout_time IS NULL
        AND COALESCE(last_seen_at, login_time) >= $3::TIMESTAMPTZ
      RETURNING *;
    `, [nowIso, connectionId, new Date(notBefore).toISOString()]);

    if (result.rowCount === 0) return null;
    const connection = result.rows[0];

    if (connection.participation_id) {
      await executor.query(`
        UPDATE lab_participations
        SET last_seen_at = GREATEST(last_seen_at, $1::TIMESTAMPTZ)
        WHERE participation_id = $2;
      `, [nowIso, connection.participation_id]);
    }

    return connection;
  }

  // Closes an individual connection with given reason (e.g. STUDENT_EXIT, SUPERSEDED, HEARTBEAT_TIMEOUT).
  async closeConnection(connectionId, reason = 'STUDENT_EXIT', at = new Date(), client) {
    const executor = client || this.#pool;
    const atIso = at instanceof Date ? at.toISOString() : new Date(at).toISOString();

    const result = await executor.query(`
      UPDATE student_lab_sessions
      SET logout_time = GREATEST($1::TIMESTAMPTZ, login_time::TIMESTAMPTZ), close_reason = $2
      WHERE student_lab_id = $3 AND logout_time IS NULL
      RETURNING *;
    `, [atIso, reason, connectionId]);

    return result.rows[0] || null;
  }

  // Returns { connectionId, participationId, usn, loginTime, logoutTime, lastSeenAt, closeReason, isOpen } or null.
  async findConnectionState(connectionId, client) {
    const executor = client || this.#pool;
    const result = await executor.query(`
      SELECT student_lab_id, participation_id, usn, login_time, logout_time, last_seen_at, close_reason
      FROM student_lab_sessions
      WHERE student_lab_id = $1;
    `, [connectionId]);

    if (result.rowCount === 0) return null;
    const row = result.rows[0];
    return {
      connectionId: row.student_lab_id,
      participationId: row.participation_id,
      usn: row.usn,
      loginTime: row.login_time,
      logoutTime: row.logout_time,
      lastSeenAt: row.last_seen_at,
      closeReason: row.close_reason,
      isOpen: row.logout_time === null,
    };
  }

  // Server-authoritative stale expiry (FR-PC-08, seq-06-expiry.puml):
  // Closes connections whose last_seen_at < cutoff, setting logout_time = last_seen_at and close_reason = HEARTBEAT_TIMEOUT.
  // Only agent connections (participation_id set) are expired: legacy flat-file sessions created by
  // scripts/start_lab.sh never send heartbeats and are left to their own end-session/end-lab flow.
  async closeStaleBefore(cutoff, client) {
    const executor = client || this.#pool;
    const cutoffIso = cutoff instanceof Date ? cutoff.toISOString() : new Date(cutoff).toISOString();

    const result = await executor.query(`
      UPDATE student_lab_sessions
      SET logout_time = COALESCE(last_seen_at, login_time),
          close_reason = 'HEARTBEAT_TIMEOUT'
      WHERE logout_time IS NULL
        AND participation_id IS NOT NULL
        AND last_seen_at < $1::TIMESTAMPTZ
      RETURNING student_lab_id;
    `, [cutoffIso]);

    return result.rowCount;
  }

  // Closes all open connections and marks participations closed for an ended lab occurrence.
  // Times are clamped to the join time: the occurrence end can lie (slightly) before a join when the end
  // was set by the database clock (legacy end-lab uses NOW()) and the join by the application clock;
  // without the clamp the CHECK lab_participations_closed_after_joined would reject the update and the
  // expiry run would fail on that lab at every tick.
  async closeAllForSession(labSessionId, reason = 'LAB_ENDED', at = new Date(), client) {
    const executor = client || this.#pool;
    const atIso = at instanceof Date ? at.toISOString() : new Date(at).toISOString();

    const connResult = await executor.query(`
      UPDATE student_lab_sessions
      SET logout_time = GREATEST($1::TIMESTAMPTZ, login_time), close_reason = $2
      WHERE logout_time IS NULL
        AND participation_id IN (
          SELECT participation_id FROM lab_participations WHERE lab_session_id = $3
        )
      RETURNING student_lab_id;
    `, [atIso, reason, labSessionId]);

    await executor.query(`
      UPDATE lab_participations
      SET closed_at = GREATEST($1::TIMESTAMPTZ, first_joined_at)
      WHERE lab_session_id = $2 AND closed_at IS NULL;
    `, [atIso, labSessionId]);

    return connResult.rowCount;
  }

  // Finds all participations for a lab occurrence (for attendance computation).
  async findBySession(labSessionId, client) {
    const executor = client || this.#pool;
    const result = await executor.query(`
      SELECT p.*, s.name, s.login_id
      FROM lab_participations p
      JOIN students s ON s.usn = p.usn
      WHERE p.lab_session_id = $1
      ORDER BY p.first_joined_at ASC;
    `, [labSessionId]);
    return result.rows;
  }

  // Lab occurrences that have ended (end_time <= now, not cancelled) but still have open participations
  // or open agent connections: input for the expiry run (seq-06). Bounded: once closed, a session
  // no longer appears, so the query does not grow with the history of past labs.
  async findEndedSessionsWithOpenWork(now = new Date(), client) {
    const executor = client || this.#pool;
    const at = now instanceof Date ? now.toISOString() : new Date(now).toISOString();
    const result = await executor.query(`
      SELECT als.lab_session_id, als.end_time
      FROM active_lab_sessions als
      WHERE als.end_time <= $1::TIMESTAMPTZ
        AND als.cancelled_at IS NULL
        AND EXISTS (
          SELECT 1 FROM lab_participations lp
          LEFT JOIN student_lab_sessions sls
            ON sls.participation_id = lp.participation_id AND sls.logout_time IS NULL
          WHERE lp.lab_session_id = als.lab_session_id
            AND (lp.closed_at IS NULL OR sls.student_lab_id IS NOT NULL)
        )
      ORDER BY als.end_time ASC;
    `, [at]);
    return result.rows;
  }

  // Lists open agent connections (for the teacher dashboard; FR-TM-01/02). ACTIVE/STALE is derived from
  // last_seen_at at read time (stm-connection). Legacy flat-file sessions (no participation) are excluded:
  // they are listed by GET /api/active-sessions.
  async listActiveParticipants(now = new Date(), staleSeconds = 30) {
    const nowMs = new Date(now).getTime();
    const result = await this.#pool.query(`
      SELECT DISTINCT ON (s.usn)
        s.usn,
        s.name,
        sls.student_lab_id AS session_id,
        sls.participation_id,
        lp.lab_session_id,
        sls.login_time,
        sls.last_seen_at,
        sls.client_platform,
        sls.client_host,
        sls.agent_version
      FROM student_lab_sessions sls
      JOIN students s ON s.usn = sls.usn
      JOIN lab_participations lp ON lp.participation_id = sls.participation_id
      WHERE sls.logout_time IS NULL
      ORDER BY s.usn, sls.login_time DESC;
    `);

    return result.rows.map((row) => {
      const lastSeenMs = row.last_seen_at ? new Date(row.last_seen_at).getTime() : new Date(row.login_time).getTime();
      const silentSec = Math.floor((nowMs - lastSeenMs) / 1000);
      const connectionState = silentSec > staleSeconds ? 'STALE' : 'ACTIVE';
      return {
        usn: row.usn,
        name: row.name,
        session_id: row.session_id,
        participation_id: row.participation_id,
        lab_session_id: row.lab_session_id,
        login_time: row.login_time,
        last_seen_at: row.last_seen_at,
        connection_state: connectionState,
        client_platform: row.client_platform,
        client_host: row.client_host,
        agent_version: row.agent_version,
      };
    });
  }

  // Connection history for a student across all sessions.
  async listConnectionsByStudent(usn) {
    const result = await this.#pool.query(`
      SELECT
        sls.student_lab_id AS connection_id,
        sls.participation_id,
        sls.lab_id,
        lp.lab_session_id,
        sls.usn,
        sls.login_time,
        sls.logout_time,
        sls.last_seen_at,
        sls.close_reason,
        sls.client_platform,
        sls.client_host,
        sls.agent_version
      FROM student_lab_sessions sls
      LEFT JOIN lab_participations lp ON lp.participation_id = sls.participation_id
      WHERE sls.usn = $1
      ORDER BY sls.login_time DESC;
    `, [usn]);
    return result.rows;
  }

  // Connections belonging to a specific participation.
  async listConnectionsByParticipation(participationId) {
    const result = await this.#pool.query(`
      SELECT
        student_lab_id AS connection_id,
        participation_id,
        usn,
        login_time,
        logout_time,
        last_seen_at,
        close_reason,
        client_platform,
        client_host,
        agent_version
      FROM student_lab_sessions
      WHERE participation_id = $1
      ORDER BY login_time ASC;
    `, [participationId]);
    return result.rows;
  }
}

module.exports = { ParticipationRepository };
