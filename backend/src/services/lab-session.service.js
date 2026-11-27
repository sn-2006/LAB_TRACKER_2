'use strict';
// Lab occurrence lifecycle (design class: LabSessionService; stm-lab-session.puml; FR-LM-01..08).
// Phase 8 replaces the transitional Phase 3 operations (audit B1-B5, TD-13, TD-51):
//   start now / schedule  duration 1..MAX_LAB_MINUTES, start not more than SCHEDULE_PAST_TOLERANCE_SECONDS in
//                         the past, no overlap with another occurrence (409), creating teacher recorded
//   end (running)         end time = now, ended_at set; only THAT occurrence's connections and
//                         participations are closed (TEACHER_ENDED); attendance frozen
//   cancel (scheduled)    cancelled_at set; start and end times unchanged
// Phase 9A: every new occurrence has a laboratory (in service) and an active subject; overlap is refused
// in the same laboratory or for the same teacher, so different laboratories run concurrently. The
// default end/cancel target is the calling teacher's own running (else next) occurrence.
const { AppError } = require('../http/app-error');

class LabSessionService {
  #labSessionRepo;
  #studentSessionRepo;
  #participationRepo;
  #attendanceService;
  #catalogueService;
  #config;
  #clock;

  constructor({ labSessionRepo, studentSessionRepo, participationRepo = null, attendanceService = null, catalogueService = null, config = {}, clock = () => new Date() }) {
    this.#labSessionRepo = labSessionRepo;
    this.#studentSessionRepo = studentSessionRepo;
    this.#participationRepo = participationRepo;
    this.#attendanceService = attendanceService;
    this.#catalogueService = catalogueService;
    this.#config = config;
    this.#clock = clock;
  }

  async startOrSchedule({ duration, scheduledStart, teacherId = null, labId, subjectId }) {
    const now = this.#clock();
    const max = this.#config.maxLabMinutes || 480;
    if (duration > max) throw new AppError(400, 'INVALID_DURATION', `duration must be between 1 and ${max} minutes`);
    const tolerance = (this.#config.schedulePastToleranceSeconds ?? 60) * 1000;
    if (scheduledStart && new Date(scheduledStart).getTime() < now.getTime() - tolerance) {
      throw new AppError(400, 'START_IN_PAST', 'scheduled_start lies in the past');
    }
    if (this.#catalogueService) await this.#catalogueService.requireSelectable(labId, subjectId);
    const result = await this.#labSessionRepo.insertOccurrenceChecked({ scheduledStart, duration, teacherId, labId, subjectId });
    if (result.overlap === 'teacher') throw new AppError(409, 'OVERLAP', 'You already have a lab session running or scheduled in this time');
    if (result.overlap) throw new AppError(409, 'OVERLAP', 'This laboratory already has a lab session running or scheduled in this time');
    const session = result.session;
    // "Start now" uses the database time (NOW()), which is later than `now` above: always active.
    const status = !scheduledStart || new Date(session.start_time) <= this.#clock() ? 'active' : 'scheduled';
    return { session, status };
  }

  // Ends the running occurrence or cancels the scheduled one. With labSessionId the target is explicit;
  // without, it is the running occurrence, else the next scheduled one (dashboard behaviour).
  // Returns { session, action: 'ended' | 'cancelled' | null }.
  async endOrCancel({ labSessionId = null, teacherId = null } = {}) {
    const now = this.#clock();
    let target;
    let running;
    if (labSessionId !== null) {
      target = await this.#labSessionRepo.findById(labSessionId);
      if (!target) throw new AppError(404, 'NO_SESSION', 'Lab session not found');
      if (teacherId && target.created_by && target.created_by !== teacherId) {
        throw new AppError(403, 'FORBIDDEN', 'You can only end your own lab sessions');
      }
      if (target.cancelled_at || target.is_active === false) throw new AppError(409, 'INVALID_STATE', 'Lab session already ended or cancelled');
      if (new Date(target.end_time) < now) throw new AppError(409, 'INVALID_STATE', 'Lab session already ended');
      running = new Date(target.start_time) <= now;
    } else {
      target = await this.#labSessionRepo.findRunningOfTeacher(teacherId, now);
      running = Boolean(target);
      if (!target) target = await this.#labSessionRepo.findNextOfTeacher(teacherId, now);
      if (!target) return { session: null, action: null };
    }

    if (!running) {
      const cancelled = await this.#labSessionRepo.cancel(target.lab_session_id, now);
      if (!cancelled) throw new AppError(409, 'INVALID_STATE', 'Lab session can no longer be cancelled');
      return { session: cancelled, action: 'cancelled' };
    }

    const ended = await this.#labSessionRepo.endEarly(target.lab_session_id, now);
    if (!ended) throw new AppError(409, 'INVALID_STATE', 'Lab session is not running');
    if (this.#participationRepo) {
      await this.#participationRepo.withTransaction((tx) =>
        this.#participationRepo.closeAllForSession(ended.lab_session_id, 'TEACHER_ENDED', now, tx));
    }
    await this.#studentSessionRepo.closeOpenLegacy(now, ended.lab_id);
    if (this.#attendanceService) await this.#attendanceService.finalize(ended.lab_session_id, now);
    return { session: ended, action: 'ended' };
  }

  getCurrent() {
    return this.#labSessionRepo.findCurrent();
  }

  getNext() {
    return this.#labSessionRepo.findNext();
  }

  listOccurrences(options) {
    return this.#labSessionRepo.listOccurrences({ ...options, now: this.#clock() });
  }

  getById(labSessionId) {
    return this.#labSessionRepo.findById(labSessionId);
  }

  // Running and upcoming occurrences in all laboratories (or one: labId).
  listLive({ labId = null, runningOnly = false } = {}) {
    return this.#labSessionRepo.listLive(this.#clock(), { labId, runningOnly });
  }
}

module.exports = { LabSessionService };
