'use strict';
// Concrete strategy: PRESENT / LATE / PARTIAL / ABSENT from configurable thresholds (FR-AT-02).
// Defaults 75 % / 10 min are PENDING CONFIRMATION (OD-01); countStale default false (OD-03).
const { AttendancePolicy } = require('./attendance-policy');
const { AttendanceStatus } = require('../enums');
const { DomainError } = require('../errors');

class ThresholdAttendancePolicy extends AttendancePolicy {
  #presentPercent;
  #lateMinutes;
  #countStale;

  constructor({ presentPercent = 75, lateMinutes = 10, countStale = false } = {}) {
    super();
    if (!(presentPercent >= 0 && presentPercent <= 100)) throw new DomainError('INVALID_PRESENT_PERCENT');
    if (!(lateMinutes >= 0)) throw new DomainError('INVALID_LATE_MINUTES');
    this.#presentPercent = presentPercent;
    this.#lateMinutes = lateMinutes;
    this.#countStale = countStale === true;
  }

  // Read by AttendanceService when it computes connected seconds.
  get countStale() { return this.#countStale; }

  getPolicyId() {
    return `threshold:v1:${this.#presentPercent}:${this.#lateMinutes}:${this.#countStale ? 'stale' : 'nostale'}`;
  }

  classify({ hasParticipation, connectedSeconds, sessionWindow, firstJoinedAt }) {
    if (!hasParticipation) return AttendanceStatus.ABSENT;
    const percent = (100 * connectedSeconds) / sessionWindow.seconds();
    if (percent < this.#presentPercent) return AttendanceStatus.PARTIAL;
    const lateAfter = sessionWindow.start.getTime() + this.#lateMinutes * 60000;
    return new Date(firstJoinedAt).getTime() > lateAfter ? AttendanceStatus.LATE : AttendanceStatus.PRESENT;
  }
}

module.exports = { ThresholdAttendancePolicy };
