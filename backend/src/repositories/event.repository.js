'use strict';
// Data access for monitoring events (design class: EventRepository; tables activity_logs, file_snapshots
// extended by migration 0007; FR-ED-04/05/07/08).
//   command.executed, agent.*, monitor.gap -> activity_logs   (discriminator event_type)
//   file.*                                 -> file_snapshots  (metadata only: content stays NULL)
// Idempotency: INSERT ... ON CONFLICT (event_id) DO NOTHING per table; ids already stored in either table
// are reported as duplicates (global uniqueness of UUIDs across the two tables, 06-data-design §6.3).

class EventRepository {
  #pool;

  constructor({ pool }) {
    this.#pool = pool;
  }

  // Everything the ingestion needs about the token's connection, or null. Times as TIMESTAMPTZ
  // (the occurrence columns are legacy TIMESTAMP in the server time zone).
  async findIngestionContext(connectionId) {
    const result = await this.#pool.query(`
      SELECT sls.student_lab_id AS connection_id,
             sls.participation_id,
             sls.usn,
             lp.lab_session_id,
             lp.first_joined_at,
             als.start_time::TIMESTAMPTZ AS lab_start,
             als.end_time::TIMESTAMPTZ AS lab_end
      FROM student_lab_sessions sls
      JOIN lab_participations lp ON lp.participation_id = sls.participation_id
      JOIN active_lab_sessions als ON als.lab_session_id = lp.lab_session_id
      WHERE sls.student_lab_id = $1;
    `, [connectionId]);
    return result.rows[0] || null;
  }

  async participationExists(participationId) {
    const r = await this.#pool.query('SELECT 1 FROM lab_participations WHERE participation_id = $1', [participationId]);
    return r.rowCount === 1;
  }

  // Phase 8 (FR-TM-03..06, NFR-PERF-05): events of one participation in RECEIVE order after a cursor
  // (received_at, event_id), so that events delivered late (after a network outage) are still picked up
  // by an incremental poll. Returns at most `limit` rows.
  async listForParticipation(participationId, { afterReceivedAt = null, afterEventId = '', limit = 200 }) {
    const result = await this.#pool.query(`
      SELECT * FROM (
        SELECT event_id::TEXT AS event_id, event_type, seq, occurred_at, received_at, student_lab_id AS connection_id,
               to_char(received_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS received_cursor,
               command, cwd, exit_code, shell, redacted, detail,
               NULL::TEXT AS path, NULL::BIGINT AS size, NULL::TEXT AS hash, NULL::BOOLEAN AS is_binary
        FROM activity_logs WHERE participation_id = $1 AND event_id IS NOT NULL
        UNION ALL
        SELECT event_id::TEXT, event_type, seq, occurred_at, received_at, student_lab_id,
               to_char(received_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
               NULL, NULL, NULL, NULL, FALSE, NULL,
               relative_path, size_bytes, hash, is_binary
        FROM file_snapshots WHERE participation_id = $1 AND event_id IS NOT NULL
      ) e
      WHERE $2::TIMESTAMPTZ IS NULL OR (e.received_at, e.event_id) > ($2::TIMESTAMPTZ, $3::TEXT)
      ORDER BY e.received_at, e.event_id
      LIMIT $4;
    `, [participationId, afterReceivedAt, afterEventId, limit]);
    return result.rows;
  }

  // Stores validated events in one transaction. Returns { inserted: Set<eventId>, duplicates: Set<eventId> }.
  // received_at is the database's clock_timestamp() per row (microseconds, increasing), so the teacher
  // timeline cursor (received_at, event_id) is strictly ordered even for batches in the same millisecond.
  async insertIgnoringDuplicates(events, { connectionId, participationId }) {
    const inserted = new Set();
    const duplicates = new Set();
    if (events.length === 0) return { inserted, duplicates };
    const client = await this.#pool.connect();
    try {
      await client.query('BEGIN');
      const ids = events.map((e) => e.eventId);
      const existing = await client.query(`
        SELECT event_id::TEXT AS id FROM activity_logs WHERE event_id = ANY($1::UUID[])
        UNION
        SELECT event_id::TEXT AS id FROM file_snapshots WHERE event_id = ANY($1::UUID[]);
      `, [ids]);
      const known = new Set(existing.rows.map((r) => r.id));

      for (const e of events) {
        if (known.has(e.eventId)) { duplicates.add(e.eventId); continue; }
        const result = e.kind === 'file'
          ? await client.query(FILE_INSERT, fileParams(e, connectionId, participationId))
          : await client.query(ACTIVITY_INSERT, activityParams(e, connectionId, participationId));
        if (result.rowCount === 1) inserted.add(e.eventId);
        else duplicates.add(e.eventId); // inserted concurrently by another request
      }
      await client.query('COMMIT');
      return { inserted, duplicates };
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {});
      throw error;
    } finally {
      client.release();
    }
  }
}

const ACTIVITY_INSERT = `
  INSERT INTO activity_logs (
    event_id, event_type, student_lab_id, participation_id, seq, occurred_at, received_at,
    command, cwd, exit_code, shell, history_id, redacted, detail
  )
  VALUES ($1::UUID, $2, $3, $4, $5, $6::TIMESTAMPTZ, clock_timestamp(), $7, $8, $9, $10, $11, $12, $13)
  ON CONFLICT (event_id) DO NOTHING
  RETURNING event_id;
`;

const FILE_INSERT = `
  INSERT INTO file_snapshots (
    event_id, event_type, student_lab_id, participation_id, seq, occurred_at, received_at,
    file_name, relative_path, size_bytes, hash, is_binary, truncated, content
  )
  VALUES ($1::UUID, $2, $3, $4, $5, $6::TIMESTAMPTZ, clock_timestamp(), $7, $8, $9, $10, $11, FALSE, NULL)
  ON CONFLICT (event_id) DO NOTHING
  RETURNING event_id;
`;

function activityParams(e, connectionId, participationId) {
  const d = e.data;
  if (e.kind === 'command') {
    const detail = d.commandTruncated ? JSON.stringify({ command_truncated: true }) : null;
    return [e.eventId, e.type, connectionId, participationId, e.seq, e.occurredAt.toISOString(),
      d.command, d.cwd, d.exitCode, d.shell, d.historyId, d.redacted, detail];
  }
  const detail = JSON.stringify(Object.fromEntries(Object.entries({
    reason: d.reason,
    platform: d.platform,
    agent_version: d.agentVersion,
    from: d.from ? d.from.toISOString() : undefined,
    to: d.to ? d.to.toISOString() : undefined,
  }).filter(([, v]) => v !== undefined && v !== null)));
  return [e.eventId, e.type, connectionId, participationId, e.seq, e.occurredAt.toISOString(),
    null, null, null, null, null, false, detail];
}

function fileParams(e, connectionId, participationId) {
  const d = e.data;
  const baseName = d.path.split('/').pop();
  return [e.eventId, e.type, connectionId, participationId, e.seq, e.occurredAt.toISOString(),
    baseName, d.path, d.size, d.sha256, d.binary];
}

module.exports = { EventRepository };
