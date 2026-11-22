'use strict';
// «transitional» Legacy student session logic used by scripts/start_lab.sh via the legacy endpoints.
// Not part of the target design: replaced by ParticipationService and the agent API (Phase 6) and
// deleted together with LegacyStudentRoutes at retirement stage R3.
// P4-4: session-scoped operations require an existing OPEN session (FR-LG-02). Callers pass a
// validated positive integer session ID.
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
  // KNOWN DEFECTS: no student authentication (TD-04/S5: anyone can start a session for any login ID
  // while the flag is on), non-atomic duplicate check (B8), 409 lockout (TD-12). Phase 6 replaces this.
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

  // Returns 'NOT_FOUND' | 'CLOSED' | 'OPEN'.
  async #sessionState(sessionId) {
    const state = await this.#studentSessionRepo.findSessionState(sessionId);
    if (state === null) return 'NOT_FOUND';
    return state.open ? 'OPEN' : 'CLOSED';
  }

  // Each returns { outcome: 'NOT_FOUND' | 'CLOSED' | 'DONE' }.
  async endSession(sessionId) {
    const state = await this.#sessionState(sessionId);
    if (state !== 'OPEN') return { outcome: state };
    await this.#studentSessionRepo.closeSession(sessionId);
    return { outcome: 'DONE' };
  }

  async logCommand(sessionId, command) {
    const state = await this.#sessionState(sessionId);
    if (state !== 'OPEN') return { outcome: state };
    await this.#logFiles.appendLineAsync(this.#logFiles.commandLogPath(sessionId), command);
    return { outcome: 'DONE' };
  }

  async logFileEvent(sessionId, content) {
    const state = await this.#sessionState(sessionId);
    if (state !== 'OPEN') return { outcome: state };
    await this.#logFiles.appendLineAsync(this.#logFiles.eventLogPath(sessionId), content);
    return { outcome: 'DONE' };
  }
}

module.exports = { LegacyStudentService };
