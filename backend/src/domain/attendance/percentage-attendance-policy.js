'use strict';
// Concrete strategy (Phase 9B): attendance by share of the ACTUAL session duration.
//   attendance % = connected seconds / session window seconds x 100
//   PRESENT  >= presentPercent (75)      PARTIAL  >= partialPercent (25) and < presentPercent
//   ABSENT   <  partialPercent, or never joined
// "Late" is a separate indicator (first join more than lateMinutes after the start), not a status.
// Boundaries are compared in integer arithmetic (connected x 100 >= percent x window), so 25 % and 75 %
// exactly are never misclassified by floating-point rounding.
const { AttendancePolicy } = require('./attendance-policy');
const { AttendanceStatus } = require('../enums');
const { DomainError } = require('../errors');

class PercentageAttendancePolicy extends AttendancePolicy {
  #presentPercent;
  #partialPercent;
  #lateMinutes;
  #countStale;

  constructor({ presentPercent = 75, partialPercent = 25, lateMinutes = 10, countStale = false } = {}) {
    super();
    if (!Number.isInteger(presentPercent) || presentPercent < 1 || presentPercent > 100) throw new DomainError('INVALID_PRESENT_PERCENT');
    if (!Number.isInteger(partialPercent) || partialPercent < 0 || partialPercent > presentPercent) throw new DomainError('INVALID_PARTIAL_PERCENT');
    if (!(lateMinutes >= 0)) throw new DomainError('INVALID_LATE_MINUTES');
    this.#presentPercent = presentPercent;
    this.#partialPercent = partialPercent;
    this.#lateMinutes = lateMinutes;
    this.#countStale = countStale === true;
  }

  get countStale() { return this.#countStale; }

  getPolicyId() {
    return `percent:v1:${this.#presentPercent}:${this.#partialPercent}:${this.#lateMinutes}:${this.#countStale ? 'stale' : 'nostale'}`;
  }

  classify({ hasParticipation, connectedSeconds, sessionWindow }) {
    if (!hasParticipation) return AttendanceStatus.ABSENT;
    const windowSeconds = sessionWindow.seconds();
    const scaled = 100 * Math.max(0, connectedSeconds);
    if (scaled >= this.#presentPercent * windowSeconds) return AttendanceStatus.PRESENT;
    if (scaled >= this.#partialPercent * windowSeconds) return AttendanceStatus.PARTIAL;
    return AttendanceStatus.ABSENT;
  }

  isLate({ hasParticipation, sessionWindow, firstJoinedAt }) {
    if (!hasParticipation || !firstJoinedAt) return false;
    return new Date(firstJoinedAt).getTime() > sessionWindow.start.getTime() + this.#lateMinutes * 60000;
  }

  // Percentage for display and storage: 2 decimals, at most 100.
  static percent(connectedSeconds, sessionWindow) {
    const w = sessionWindow.seconds();
    if (!(w > 0)) return 0;
    return Math.min(100, Math.round((10000 * Math.max(0, connectedSeconds)) / w) / 100);
  }
}

module.exports = { PercentageAttendancePolicy };
