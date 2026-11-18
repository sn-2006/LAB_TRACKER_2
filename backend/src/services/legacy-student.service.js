'use strict';
// «transitional» Legacy student session logic used by scripts/start_lab.sh via the legacy endpoints.
// Not part of the target design: replaced by ParticipationService and the agent API (Phase 6) and
// deleted together with LegacyStudentRoutes at retirement stage R3.
class LegacyStudentService {
  #studentRepo;
  #labSessionRepo;
  #studentSessionRepo;
  #logFiles;

  constructor({ studentRepo, labSessionRepo, studentSessionRepo, logFiles }) {
    this.#studentRepo = studentRepo;
    this.#labSessionRepo = labSessionRepo;
    this.#studentSessionRepo = studentSessionRepo;
    this.#logFiles = logFiles;
  }

  // Returns { outcome: 'NOT_REGISTERED' | 'NO_ACTIVE_LAB' | 'ALREADY_ACTIVE' | 'STARTED', sessionId? }.
  // KNOWN DEFECTS: no student authentication (TD-04), non-atomic duplicate check (B8), 409 lockout (TD-12).
  async startSession(loginId) {
    // 1. Find student
    const usn = await this.#studentRepo.findUsnByLoginId(loginId);
    if (usn === null) return { outcome: 'NOT_REGISTERED' };

    // 2. Check if lab session is active
    if ((await this.#labSessionRepo.countActiveNow()) === 0) return { outcome: 'NO_ACTIVE_LAB' };

    // 3. Prevent duplicate sessions
    if (await this.#studentSessionRepo.hasOpenSession(usn)) return { outcome: 'ALREADY_ACTIVE' };

    // 4. Session creation
    const sessionId = await this.#studentSessionRepo.insertSession(usn);

    // 5. Update log path
    await this.#studentSessionRepo.setLogFilePath(sessionId, this.#logFiles.eventLogPath(sessionId));

    return { outcome: 'STARTED', sessionId };
  }

  endSession(sessionId) {
    return this.#studentSessionRepo.closeSession(sessionId);
  }

  logCommand(sessionId, command) {
    this.#logFiles.appendLine(this.#logFiles.commandLogPath(sessionId), command);
  }

  logFileEvent(sessionId, content) {
    this.#logFiles.appendLine(this.#logFiles.eventLogPath(sessionId), content);
  }
}

module.exports = { LegacyStudentService };
