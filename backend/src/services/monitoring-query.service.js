'use strict';
// Teacher monitoring queries (design class: MonitoringQueryService).
// Preserves character-for-character query compatibility for GET /api/active-sessions (golden master),
// and adds Phase 6 connection history methods.

class MonitoringQueryService {
  #studentSessionRepo;
  #participationRepo;
  #logFiles;
  #config;

  constructor({ studentSessionRepo, participationRepo, logFiles, config } = {}) {
    this.#studentSessionRepo = studentSessionRepo;
    this.#participationRepo = participationRepo;
    this.#logFiles = logFiles;
    this.#config = config || {};
  }

  // Exact contract kept for legacy flat-file sessions and golden master tests.
  async listActiveSessionsWithLogs() {
    const rows = await this.#studentSessionRepo.listOpenWithStudent();
    return rows.map((session) => {
      const sessionId = session.session_id;
      const commandFile = this.#logFiles.commandLogPath(sessionId);
      const logFile = this.#logFiles.eventLogPath(sessionId);

      console.log('Reading:', commandFile, logFile);

      const terminal = this.#logFiles.readIfExists(commandFile);
      const files = this.#logFiles.readIfExists(logFile);

      return {
        ...session,
        terminal,
        files,
      };
    });
  }

  // Phase 6 enriched participant list with connection state
  async listActiveParticipants(now = new Date()) {
    if (this.#participationRepo) {
      const staleSeconds = (this.#config && this.#config.heartbeatStaleSeconds) || 30;
      return this.#participationRepo.listActiveParticipants(now, staleSeconds);
    }
    return this.listActiveSessionsWithLogs();
  }

  // Teacher query to view connection history of a student (FR-HI-04).
  async getStudentConnectionHistory(usn) {
    if (!this.#participationRepo) return [];
    return this.#participationRepo.listConnectionsByStudent(usn);
  }

  // Teacher query to view connection history of a participation.
  async getParticipationConnections(participationId) {
    if (!this.#participationRepo) return [];
    return this.#participationRepo.listConnectionsByParticipation(participationId);
  }
}

module.exports = { MonitoringQueryService };
