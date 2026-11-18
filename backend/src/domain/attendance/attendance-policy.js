'use strict';
// «strategy» AttendancePolicy (interface emulated by an abstract base class).
// AttendanceInput: { hasParticipation, connectedSeconds, sessionWindow: TimeInterval,
//                    firstJoinedAt: Date | null, connectedAtEnd: Boolean }
const { DomainError } = require('../errors');

class AttendancePolicy {
  constructor() {
    if (new.target === AttendancePolicy) throw new DomainError('ABSTRACT_CLASS', 'AttendancePolicy is an interface');
  }

  classify(input) { throw new DomainError('NOT_IMPLEMENTED', 'classify must be implemented'); }
  getPolicyId() { throw new DomainError('NOT_IMPLEMENTED', 'getPolicyId must be implemented'); }
}

module.exports = { AttendancePolicy };
