'use strict';
// Teacher monitoring queries (design class: MonitoringQueryService).
// Phase 3 «transitional»: reads the legacy flat-file logs. Phase 6 reads events from the database.
class MonitoringQueryService {
  #studentSessionRepo;
  #logFiles;

  constructor({ studentSessionRepo, logFiles }) {
    this.#studentSessionRepo = studentSessionRepo;
    this.#logFiles = logFiles;
  }

  // KNOWN DEFECT (TD-34): synchronous whole-file reads on every poll; Phase 6.
  async listActiveSessionsWithLogs() {
    const rows = await this.#studentSessionRepo.listOpenWithStudent();
    return rows.map(session => {
      const sessionId = session.session_id;
      const commandFile = this.#logFiles.commandLogPath(sessionId);
      const logFile = this.#logFiles.eventLogPath(sessionId);

      console.log("Reading:", commandFile, logFile);

      const terminal = this.#logFiles.readIfExists(commandFile);
      const files = this.#logFiles.readIfExists(logFile);

      return {
        ...session,
        terminal,
        files
      };
    });
  }
}

module.exports = { MonitoringQueryService };
