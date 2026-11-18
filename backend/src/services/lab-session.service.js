'use strict';
// Lab occurrence lifecycle (design class: LabSessionService).
// Phase 3 «transitional» operations reproduce the current behaviour. The designed operations
// (startNow/schedule with validation, endEarly/cancel per occurrence) replace them in Phase 6.
class LabSessionService {
  #labSessionRepo;
  #studentSessionRepo;

  constructor({ labSessionRepo, studentSessionRepo }) {
    this.#labSessionRepo = labSessionRepo;
    this.#studentSessionRepo = studentSessionRepo;
  }

  // «transitional» Start now (no scheduledStart) or schedule. Status is derived from the stored start time.
  async startOrSchedule({ duration, scheduledStart }) {
    const session = await this.#labSessionRepo.insertOccurrence({ scheduledStart, duration });
    const now = new Date();
    const startAt = new Date(session.start_time);
    const status = startAt <= now ? 'active' : 'scheduled';
    return { session, status };
  }

  // «transitional» KNOWN DEFECT (B5/TD-13): ends running AND scheduled rows and closes ALL student sessions.
  async endCurrent() {
    const session = await this.#labSessionRepo.endRunningOrScheduled();
    await this.#studentSessionRepo.closeAllOpen();
    return session;
  }

  getCurrent() {
    return this.#labSessionRepo.findCurrent();
  }

  getNext() {
    return this.#labSessionRepo.findNext();
  }
}

module.exports = { LabSessionService };
