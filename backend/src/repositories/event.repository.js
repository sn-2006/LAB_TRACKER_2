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

  // Stores validated events in one transaction. Returns { inserted: Set<eventId>, duplicates: Set<eventId> }.
  async insertIgnoringDuplicates(events, { connectionId, participationId, receivedAt }) {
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
      const received = new Date(receivedAt).toISOString();

      for (const e of events) {
        if (known.has(e.eventId)) { duplicates.add(e.eventId); continue; }
        const result = e.kind === 'file'
          ? await client.query(FILE_INSERT, fileParams(e, connectionId, participationId, received))
          : await client.query(ACTIVITY_INSERT, activityParams(e, connectionId, participationId, received));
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
  VALUES ($1::UUID, $2, $3, $4, $5, $6::TIMESTAMPTZ, $7::TIMESTAMPTZ, $8, $9, $10, $11, $12, $13, $14)
  ON CONFLICT (event_id) DO NOTHING
  RETURNING event_id;
`;

const FILE_INSERT = `
  INSERT INTO file_snapshots (
    event_id, event_type, student_lab_id, participation_id, seq, occurred_at, received_at,
    file_name, relative_path, size_bytes, hash, is_binary, truncated, content
  )
  VALUES ($1::UUID, $2, $3, $4, $5, $6::TIMESTAMPTZ, $7::TIMESTAMPTZ, $8, $9, $10, $11, $12, FALSE, NULL)
  ON CONFLICT (event_id) DO NOTHING
  RETURNING event_id;
`;

function activityParams(e, connectionId, participationId, received) {
  const d = e.data;
  if (e.kind === 'command') {
    const detail = d.commandTruncated ? JSON.stringify({ command_truncated: true }) : null;
    return [e.eventId, e.type, connectionId, participationId, e.seq, e.occurredAt.toISOString(), received,
      d.command, d.cwd, d.exitCode, d.shell, d.historyId, d.redacted, detail];
  }
  const detail = JSON.stringify(Object.fromEntries(Object.entries({
    reason: d.reason,
    platform: d.platform,
    agent_version: d.agentVersion,
    from: d.from ? d.from.toISOString() : undefined,
    to: d.to ? d.to.toISOString() : undefined,
  }).filter(([, v]) => v !== undefined && v !== null)));
  return [e.eventId, e.type, connectionId, participationId, e.seq, e.occurredAt.toISOString(), received,
    null, null, null, null, null, false, detail];
}

function fileParams(e, connectionId, participationId, received) {
  const d = e.data;
  const baseName = d.path.split('/').pop();
  return [e.eventId, e.type, connectionId, participationId, e.seq, e.occurredAt.toISOString(), received,
    baseName, d.path, d.size, d.sha256, d.binary];
}

module.exports = { EventRepository };
