'use strict';
// Student participation and connection management (design class: ParticipationService).
// Implements FR-SA-03..05, FR-PC-01..13, COR C1, SEC-04.
const { AppError } = require('../http/app-error');

const UNIQUE_VIOLATION = '23505';

// 401 REVOKED with the (lower-case) close reason, so the agent can tell the student why monitoring
// stopped: superseded, heartbeat_timeout, lab_ended, teacher_ended, student_exit (FR-PC-11/13).
function revokedError(closeReason) {
  return new AppError(401, 'REVOKED', 'Connection has been closed or superseded', {
    extraBody: { close_reason: closeReason ? String(closeReason).toLowerCase() : null },
  });
}

class ParticipationService {
  #authService;
  #labSessionRepo;
  #participationRepo;
  #tokenService;
  #config;
  #clock;

  constructor({ authService, labSessionRepo, participationRepo, tokenService, config, clock = () => new Date() }) {
    this.#authService = authService;
    this.#labSessionRepo = labSessionRepo;
    this.#participationRepo = participationRepo;
    this.#tokenService = tokenService;
    this.#config = config || {};
    this.#clock = clock;
  }

  // Student joins an active lab session.
  // Reconnects reuse existing participation (resumed = true) and supersede earlier connections.
  async joinLab({ loginId, password, clientInfo, now = this.#clock() }) {
    const student = await this.#authService.authenticateStudent(loginId, password);
    if (!student) {
      throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid credentials');
    }

    const activeLab = await this.#labSessionRepo.findActiveAt(now);
    if (!activeLab) {
      const nextLab = await this.#labSessionRepo.findNextAfter(now);
      const extraBody = {
        next_lab: nextLab
          ? {
              lab_session_id: nextLab.lab_session_id,
              start_time: new Date(nextLab.start_time).toISOString(),
              end_time: new Date(nextLab.end_time).toISOString(),
            }
          : null,
      };
      throw new AppError(403, 'NO_ACTIVE_LAB', 'No lab session is currently active', { extraBody });
    }

    const graceSeconds = this.#config.reconnectGraceSeconds || 300;
    const labEndTime = new Date(activeLab.end_time);
    const expSec = Math.floor(labEndTime.getTime() / 1000) + graceSeconds;
    const expiresAt = new Date(expSec * 1000);

    const result = await this.#joinWithRetry(async (tx) => {
      // 0. One join per student at a time (NFR-REL-08); the newest login wins.
      if (typeof this.#participationRepo.lockStudent === 'function') await this.#participationRepo.lockStudent(student.usn, tx);

      // 1. Supersede any open connection of this student
      await this.#participationRepo.closeOpenConnectionsOf(student.usn, 'SUPERSEDED', now, tx);

      // 2. Find or create participation for (activeLab, student.usn)
      const { participation, resumed } = await this.#participationRepo.findOrCreate(
        { labSessionId: activeLab.lab_session_id, usn: student.usn, now },
        tx
      );

      // 3. Insert new connection
      const connection = await this.#participationRepo.insertConnection(
        {
          participationId: participation.participation_id,
          usn: student.usn,
          labId: activeLab.lab_id || 1,
          clientInfo,
          now,
        },
        tx
      );

      return { participation, connection, resumed };
    });

    const token = this.#tokenService.issueStudentToken({
      student,
      connectionId: result.connection.student_lab_id,
      participationId: result.participation.participation_id,
      labSessionId: activeLab.lab_session_id,
      expiresAt,
      graceSeconds,
    });

    return {
      token,
      expires_at: expiresAt.toISOString(),
      participation_id: result.participation.participation_id,
      connection_id: result.connection.student_lab_id,
      resumed: result.resumed,
      lab: {
        lab_session_id: activeLab.lab_session_id,
        start_time: new Date(activeLab.start_time).toISOString(),
        end_time: new Date(activeLab.end_time).toISOString(),
      },
      server_time: new Date(now).toISOString(),
    };
  }

  // Two concurrent logins of the same student: the partial unique index (one open connection per
  // student, migration 0006) makes the later INSERT fail with 23505 after the earlier transaction
  // commits. Retrying runs the whole join again, which then supersedes the connection just opened
  // (FR-PC-04: the newest login wins, exactly one connection stays open).
  async #joinWithRetry(work, attempts = 3) {
    for (let attempt = 1; ; attempt++) {
      try {
        return await this.#participationRepo.withTransaction(work);
      } catch (error) {
        if (!(error && error.code === UNIQUE_VIOLATION) || attempt >= attempts) throw error;
      }
    }
  }

  // Heartbeat updating connection and participation last-seen timestamps.
  // Fails with 401 REVOKED if connection was superseded, timed out, or closed. A connection silent for
  // longer than RECONNECT_GRACE_SECONDS is closed by this heartbeat (HEARTBEAT_TIMEOUT) instead of being
  // revived, even if the expiry run has not reached it yet (FR-PC-07/08).
  async heartbeat({ claims, now = this.#clock() }) {
    if (!claims || !claims.connection_id) {
      throw new AppError(401, 'INVALID_TOKEN', 'Token missing connection binding');
    }

    const graceSeconds = this.#config.reconnectGraceSeconds || 300;
    const notBefore = new Date(new Date(now).getTime() - graceSeconds * 1000);
    const touched = await this.#participationRepo.touchConnection(claims.connection_id, now, undefined, { notBefore });
    if (!touched) {
      const state = await this.#participationRepo.findConnectionState(claims.connection_id);
      throw revokedError(state && state.closeReason);
    }

    const activeLab = await this.#labSessionRepo.findActiveAt(now);
    let state = 'active';

    if (!activeLab || activeLab.lab_session_id !== claims.lab_session_id) {
      state = 'ended';
    } else {
      const warningSec = this.#config.labEndingWarningSeconds || 120;
      const labEndMs = new Date(activeLab.end_time).getTime();
      const nowMs = new Date(now).getTime();
      if (nowMs >= labEndMs - (warningSec * 1000)) {
        state = 'ending';
      }
    }

    return {
      state,
      lab_end_time: activeLab ? new Date(activeLab.end_time).toISOString() : null,
      server_time: new Date(now).toISOString(),
    };
  }

  // Student leaves explicitly. The only reason a client may give is its own exit (FR-SA-09); the other
  // close reasons are set by the server and cannot be claimed by an agent (FR-PC-13).
  async leave({ claims, now = this.#clock() }) {
    if (claims && claims.connection_id) {
      await this.#participationRepo.closeConnection(claims.connection_id, 'STUDENT_EXIT', now);
    }
  }

  // Server-authoritative expiry for stale connections exceeding grace period.
  async expireStale({ now = this.#clock() } = {}) {
    const graceSeconds = this.#config.reconnectGraceSeconds || 300;
    const cutoff = new Date(new Date(now).getTime() - (graceSeconds * 1000));
    return this.#participationRepo.closeStaleBefore(cutoff);
  }
}

module.exports = { ParticipationService, revokedError };
