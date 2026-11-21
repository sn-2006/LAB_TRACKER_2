'use strict';
// Student participation and connection management (design class: ParticipationService).
// Implements FR-SA-03..05, FR-PC-01..13, COR C1, SEC-04.
const { AppError } = require('../http/app-error');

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

    const result = await this.#participationRepo.withTransaction(async (tx) => {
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

  // Heartbeat updating connection and participation last-seen timestamps.
  // Fails with 401 REVOKED if connection was superseded, timed out, or closed.
  async heartbeat({ claims, now = this.#clock() }) {
    if (!claims || !claims.connection_id) {
      throw new AppError(401, 'INVALID_TOKEN', 'Token missing connection binding');
    }

    const touched = await this.#participationRepo.touchConnection(claims.connection_id, now);
    if (!touched) {
      throw new AppError(401, 'REVOKED', 'Connection has been closed or superseded');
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

  // Student leaves explicitly.
  async leave({ claims, reason = 'STUDENT_EXIT', now = this.#clock() }) {
    if (claims && claims.connection_id) {
      await this.#participationRepo.closeConnection(claims.connection_id, reason, now);
    }
  }

  // Server-authoritative expiry for stale connections exceeding grace period.
  async expireStale({ now = this.#clock() } = {}) {
    const graceSeconds = this.#config.reconnectGraceSeconds || 300;
    const cutoff = new Date(new Date(now).getTime() - (graceSeconds * 1000));
    return this.#participationRepo.closeStaleBefore(cutoff);
  }
}

module.exports = { ParticipationService };
