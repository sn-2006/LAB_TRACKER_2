'use strict';
// Concrete strategy reproducing the EXISTING rule (server attendance query: present if connected at the
// end of the session). Kept for comparison and backward compatibility while OD-01 is pending.
const { AttendancePolicy } = require('./attendance-policy');
const { AttendanceStatus } = require('../enums');

class PresentAtEndPolicy extends AttendancePolicy {
  getPolicyId() {
    return 'present-at-end:v0';
  }

  classify({ hasParticipation, connectedAtEnd }) {
    return hasParticipation && connectedAtEnd ? AttendanceStatus.PRESENT : AttendanceStatus.ABSENT;
  }
}

module.exports = { PresentAtEndPolicy };
