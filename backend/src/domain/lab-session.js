'use strict';
// LabSession = one lab OCCURRENCE (table active_lab_sessions). State chart: stm-lab-session.puml.
// The state is derived from the times (time-driven), never stored as a status column.
const { LabSessionState } = require('./enums');
const { DomainError } = require('./errors');
const { TimeInterval } = require('./value-objects/time-interval');

const toDateOrNull = (v) => (v === null || v === undefined ? null : new Date(v));

class LabSession {
  #labSessionId;
  #startTime;
  #endTime;
  #cancelledAt;
  #endedAt;
  #attendanceFinalizedAt;

  constructor({ labSessionId = null, startTime, endTime, cancelledAt = null, endedAt = null, attendanceFinalizedAt = null }) {
    const window = new TimeInterval(startTime, endTime); // validates the times
    if (window.seconds() <= 0) throw new DomainError('INVALID_INTERVAL', 'endTime must be after startTime');
    this.#labSessionId = labSessionId;
    this.#startTime = window.start;
    this.#endTime = window.end;
    this.#cancelledAt = toDateOrNull(cancelledAt);
    this.#endedAt = toDateOrNull(endedAt);
    this.#attendanceFinalizedAt = toDateOrNull(attendanceFinalizedAt);
  }

  get labSessionId() { return this.#labSessionId; }
  get startTime() { return new Date(this.#startTime.getTime()); }
  get endTime() { return new Date(this.#endTime.getTime()); }
  get cancelledAt() { return toDateOrNull(this.#cancelledAt); }
  get endedAt() { return toDateOrNull(this.#endedAt); }
  get attendanceFinalizedAt() { return toDateOrNull(this.#attendanceFinalizedAt); }

  getState(now) {
    const t = new Date(now);
    if (this.#cancelledAt) return LabSessionState.CANCELLED;
    if (t < this.#startTime) return LabSessionState.SCHEDULED;
    if (t < this.#endTime) return LabSessionState.ACTIVE;
    return LabSessionState.ENDED;
  }

  isActiveAt(now) {
    return this.getState(now) === LabSessionState.ACTIVE;
  }

  // ACTIVE and within the last `warningSeconds` before the end (sub-state ENDING).
  isEndingAt(now, warningSeconds) {
    return this.isActiveAt(now) && new Date(now).getTime() >= this.#endTime.getTime() - warningSeconds * 1000;
  }

  overlaps(other) {
    return this.getWindow().overlaps(other.getWindow());
  }

  endEarly(now) {
    if (!this.isActiveAt(now)) throw new DomainError('LAB_NOT_ACTIVE');
    this.#endTime = new Date(now);
    this.#endedAt = new Date(now);
  }

  // Start and end times stay unchanged (FR-LM-07; fixes audit defect B5).
  cancel(now) {
    if (this.getState(now) !== LabSessionState.SCHEDULED) throw new DomainError('LAB_NOT_SCHEDULED');
    this.#cancelledAt = new Date(now);
  }

  // Idempotent: a second call keeps the first finalisation time.
  markAttendanceFinalized(now) {
    if (this.getState(now) !== LabSessionState.ENDED) throw new DomainError('LAB_NOT_ENDED');
    if (!this.#attendanceFinalizedAt) this.#attendanceFinalizedAt = new Date(now);
  }

  getWindow() {
    return new TimeInterval(this.#startTime, this.#endTime);
  }
}

module.exports = { LabSession };
