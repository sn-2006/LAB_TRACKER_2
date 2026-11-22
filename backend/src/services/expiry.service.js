'use strict';
// Server-side expiry run (design class: ExpiryService; seq-06-expiry.puml; FR-PC-06/08/10, NFR-REL-07).
// Each run:
//   1. closes agent connections silent for longer than RECONNECT_GRACE_SECONDS
//      (logout_time = last seen time, close_reason HEARTBEAT_TIMEOUT; FR-PC-08)
//   2. for every lab occurrence that has ended (end_time <= now, not cancelled) and still has open
//      participations or connections: closes them with LAB_ENDED at the occurrence end time (FR-PC-10)
// STALE needs no write: it is derived from last_seen_at at read time (stm-connection).
//   3  (Phase 8) freezes the attendance of every ended Phase 8 occurrence (seq-06 "finalise", FR-AT-05)
// Runs on a timer (EXPIRY_INTERVAL_SECONDS, default 30, <= 30 as designed); runs never overlap, and a
// failed run is logged and retried at the next tick.

class ExpiryService {
  #participationRepo;
  #attendanceService;
  #config;
  #logger;
  #clock;
  #timer = null;
  #running = null;

  constructor({ participationRepo, attendanceService = null, config = {}, logger, clock = () => new Date() }) {
    this.#participationRepo = participationRepo;
    this.#attendanceService = attendanceService;
    this.#config = config;
    this.#logger = logger;
    this.#clock = clock;
  }

  async runOnce(now = this.#clock()) {
    const graceSeconds = this.#config.reconnectGraceSeconds || 300;
    const cutoff = new Date(new Date(now).getTime() - graceSeconds * 1000);

    const closedStale = await this.#participationRepo.closeStaleBefore(cutoff);

    const ended = await this.#participationRepo.findEndedSessionsWithOpenWork(now);
    let closedByLabEnd = 0;
    for (const session of ended) {
      closedByLabEnd += await this.#participationRepo.withTransaction((tx) =>
        this.#participationRepo.closeAllForSession(session.lab_session_id, 'LAB_ENDED', session.end_time, tx));
    }

    const finalized = this.#attendanceService ? await this.#attendanceService.finalizeEnded(now) : 0;

    const report = { closedStale, closedByLabEnd, endedSessions: ended.length, finalized };
    if (closedStale > 0 || ended.length > 0 || finalized > 0) this.#logger.info('expiry.run', report);
    return report;
  }

  // Runs once immediately (after start-up, e.g. following a restart), then every intervalSeconds.
  start(intervalSeconds = this.#config.expiryIntervalSeconds) {
    if (this.#timer || !intervalSeconds) return false;
    const tick = () => {
      if (this.#running) return; // never overlap runs
      this.#running = this.runOnce()
        .catch((error) => this.#logger.error('expiry.failed', { error_name: error.name, error_message: error.message }))
        .finally(() => { this.#running = null; });
    };
    this.#timer = setInterval(tick, intervalSeconds * 1000);
    if (typeof this.#timer.unref === 'function') this.#timer.unref();
    setImmediate(tick);
    return true;
  }

  // Stops the timer and waits for a run in progress to finish.
  async stop() {
    if (this.#timer) clearInterval(this.#timer);
    this.#timer = null;
    if (this.#running) await this.#running;
  }

  get isRunning() { return this.#timer !== null; }
}

module.exports = { ExpiryService };
