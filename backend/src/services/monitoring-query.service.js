'use strict';
// Teacher monitoring queries (design class: MonitoringQueryService; FR-TM-01..06/09).
//   listActiveSessionsWithLogs  GET /api/active-sessions: open sessions (agent and legacy) with
//                               participation_id, lab_session_id and connection_state (ACTIVE | STALE for agent
//                               connections, null for legacy rows); `terminal`/`files` still carry the legacy
//                               flat-file logs (read asynchronously: NFR-PERF-08, TD-34)
//   getTimeline                 GET /api/participations/:id/events: incremental, cursor-based (NFR-PERF-05)
const { AppError } = require('../http/app-error');

const MAX_PAGE = 200;

function encodeCursor(row) {
  // Microsecond precision (received_cursor from SQL): a JS Date would truncate to milliseconds.
  return Buffer.from(`${row.received_cursor}|${row.event_id}`, 'utf8').toString('base64url');
}

function decodeCursor(cursor) {
  if (cursor === undefined || cursor === null || cursor === '') return { afterReceivedAt: null, afterEventId: '' };
  const text = typeof cursor === 'string' && cursor.length <= 200 ? Buffer.from(cursor, 'base64url').toString('utf8') : '';
  const m = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z)\|([0-9a-f-]{36})$/.exec(text);
  if (!m) throw new AppError(400, 'VALIDATION', 'after must be a cursor returned by this endpoint');
  return { afterReceivedAt: m[1], afterEventId: m[2] };
}

function toTimelineEntry(row) {
  const base = {
    event_id: row.event_id, type: row.event_type, seq: Number(row.seq), connection_id: row.connection_id,
    occurred_at: new Date(row.occurred_at).toISOString(), received_at: new Date(row.received_at).toISOString(),
  };
  if (row.event_type === 'command.executed') {
    let detail = null;
    try { detail = row.detail ? JSON.parse(row.detail) : null; } catch { detail = null; }
    return { ...base, data: { command: row.command, cwd: row.cwd, exit_code: row.exit_code, shell: row.shell, redacted: row.redacted === true,
      command_truncated: Boolean(detail && detail.command_truncated) } };
  }
  if (row.event_type && row.event_type.startsWith('file.')) {
    return { ...base, data: { path: row.path, size: row.size === null ? null : Number(row.size), sha256: row.hash, binary: row.is_binary === true } };
  }
  let detail = {};
  try { detail = row.detail ? JSON.parse(row.detail) : {}; } catch { detail = {}; }
  return { ...base, data: detail };
}

class MonitoringQueryService {
  #studentSessionRepo;
  #participationRepo;
  #eventRepo;
  #logFiles;
  #config;
  #clock;

  constructor({ studentSessionRepo, participationRepo, eventRepo = null, logFiles, config, clock = () => new Date() } = {}) {
    this.#studentSessionRepo = studentSessionRepo;
    this.#participationRepo = participationRepo;
    this.#eventRepo = eventRepo;
    this.#logFiles = logFiles;
    this.#config = config || {};
    this.#clock = clock;
  }

  async listActiveSessionsWithLogs(now = this.#clock()) {
    const staleMs = (this.#config.heartbeatStaleSeconds || 30) * 1000;
    const rows = await this.#studentSessionRepo.listOpenWithStudent();
    return Promise.all(rows.map(async ({ last_seen_at: lastSeen, ...session }) => {
      const [terminal, files] = await Promise.all([
        this.#logFiles.readIfExistsAsync(this.#logFiles.commandLogPath(session.session_id)),
        this.#logFiles.readIfExistsAsync(this.#logFiles.eventLogPath(session.session_id)),
      ]);
      let connectionState = null;
      if (session.participation_id) {
        const silent = new Date(now).getTime() - new Date(lastSeen || session.login_time).getTime();
        connectionState = silent > staleMs ? 'STALE' : 'ACTIVE';
      }
      return { ...session, connection_state: connectionState, terminal, files };
    }));
  }

  // Agent connections only, one row per student (Phase 6 view).
  async listActiveParticipants(now = new Date()) {
    const staleSeconds = (this.#config && this.#config.heartbeatStaleSeconds) || 30;
    return this.#participationRepo.listActiveParticipants(now, staleSeconds);
  }

  // Returns { events, next_cursor } or null when the participation does not exist.
  async getTimeline(participationId, { after, limit } = {}) {
    const n = limit === undefined ? MAX_PAGE : limit;
    const cursor = decodeCursor(after);
    if (!(await this.#eventRepo.participationExists(participationId))) return null;
    const rows = await this.#eventRepo.listForParticipation(participationId, { ...cursor, limit: n });
    const last = rows[rows.length - 1];
    return { events: rows.map(toTimelineEntry), next_cursor: last ? encodeCursor(last) : (after || null) };
  }

  async getStudentConnectionHistory(usn) {
    return this.#participationRepo.listConnectionsByStudent(usn);
  }

  async getParticipationConnections(participationId) {
    return this.#participationRepo.listConnectionsByParticipation(participationId);
  }
}

module.exports = { MonitoringQueryService, encodeCursor, decodeCursor, MAX_PAGE };
