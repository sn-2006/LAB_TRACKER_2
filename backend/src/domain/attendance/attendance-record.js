'use strict';
// Immutable attendance result of one student for one LabSession (frozen at lab end, FR-AT-05).
const { AttendanceStatus, isOneOf } = require('../enums');
const { DomainError } = require('../errors');

class AttendanceRecord {
  constructor({ labSessionId, usn, status, connectedSeconds, firstJoinedAt = null, lastSeenAt = null, connectionCount = 0, policyId, computedAt }) {
    if (!isOneOf(AttendanceStatus, status)) throw new DomainError('INVALID_ATTENDANCE_STATUS');
    if (!Number.isInteger(connectedSeconds) || connectedSeconds < 0) throw new DomainError('INVALID_CONNECTED_SECONDS');
    if (!policyId) throw new DomainError('POLICY_ID_REQUIRED');
    this.labSessionId = labSessionId;
    this.usn = usn;
    this.status = status;
    this.connectedSeconds = connectedSeconds;
    this.firstJoinedAt = firstJoinedAt ? new Date(firstJoinedAt) : null;
    this.lastSeenAt = lastSeenAt ? new Date(lastSeenAt) : null;
    this.connectionCount = connectionCount;
    this.policyId = policyId;
    this.computedAt = new Date(computedAt);
    Object.freeze(this);
  }
}

module.exports = { AttendanceRecord };
