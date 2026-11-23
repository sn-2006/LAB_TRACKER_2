'use strict';
// Student participation and connection management (design class: ParticipationService).
// Implements FR-SA-03..05, FR-PC-01..13, COR C1, SEC-04.
// Phase 9A: several laboratories can run at once. The join target is chosen among the RUNNING occurrences:
//   lab_id given      -> the running occurrence of that laboratory (403 NO_ACTIVE_LAB if none)
//   otherwise         -> those whose subject expects the student (enrolled, or subject without enrolment);
//                        one -> joined; several -> the one already joined, else 409 LAB_CHOICE_REQUIRED
//                        with the choices; none -> 403 NOT_ENROLLED
// A student outside the subject's cohort is refused (403 NOT_ENROLLED) even with lab_id.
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
  #subjectRepo;
  #config;
  #clock;

  constructor({ authService, labSessionRepo, participationRepo, tokenService, subjectRepo = null, config, clock = () => new Date() }) {
    this.#authService = authService;
    this.#labSessionRepo = labSessionRepo;
    this.#participationRepo = participationRepo;
    this.#tokenService = tokenService;
    this.#subjectRepo = subjectRepo;
    this.#config = config || {};
    this.#clock = clock;
  }

  // Student joins an active lab session.
  // Reconnects reuse existing participation (resumed = true) and supersede earlier connections.
  async joinLab({ loginId, password, clientInfo, labId = null, now = this.#clock() }) {
    const student = await this.#authService.authenticateStudent(loginId, password);
    if (!student) {
      throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid credentials');
    }

    const activeLab = await this.#chooseOccurrence(student, labId, now);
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
        lab_id: activeLab.lab_id,
        lab_name: activeLab.lab_name || null,
        subject_name: activeLab.subject_name || null,
        start_time: new Date(activeLab.start_time).toISOString(),
        end_time: new Date(activeLab.end_time).toISOString(),
      },
      server_time: new Date(now).toISOString(),
    };
  }

  async #chooseOccurrence(student, labId, now) {
    if (typeof this.#labSessionRepo.listLive !== 'function') return this.#labSessionRepo.findActiveAt(now); // Phase 8 wiring
    let running = await this.#labSessionRepo.listLive(now, { runningOnly: true, labId });
    if (running.length === 0) return null;
    const expected = [];
    for (const occ of running) {
      if (occ.subject_id === null || occ.subject_id === undefined || !this.#subjectRepo || await this.#subjectRepo.isExpected(occ.subject_id, student.usn)) expected.push(occ);
    }
    if (expected.length === 0) {
      throw new AppError(403, 'NOT_ENROLLED', 'You are not enrolled in the subject of the running lab session');
    }
    running = expected;
    if (running.length > 1) {
      const joined = await this.#participationRepo.findSessionsWithParticipation(student.usn, running.map((o) => o.lab_session_id));
      if (joined.length === 1) running = running.filter((o) => o.lab_session_id === joined[0]);
    }
    if (running.length > 1) {
      throw new AppError(409, 'LAB_CHOICE_REQUIRED', 'Several laboratories are running: choose one', {
        extraBody: {
          choices: running.map((o) => ({
            lab_id: o.lab_id, lab_name: o.lab_name, subject_code: o.subject_code, subject_name: o.subject_name,
            teacher_name: o.teacher_name, end_time: new Date(o.end_time).toISOString(),
          })),
        },
      });
    }
    return running[0];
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

    // Phase 9A: the student's OWN occurrence (other laboratories may run at the same time).
    const own = await this.#labSessionRepo.findById(claims.lab_session_id);
    const nowMs0 = new Date(now).getTime();
    const activeLab = own && own.is_active !== false && !own.cancelled_at
      && new Date(own.start_time).getTime() <= nowMs0 && new Date(own.end_time).getTime() >= nowMs0 ? own : null;
    let state = 'active';

    if (!activeLab) {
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
