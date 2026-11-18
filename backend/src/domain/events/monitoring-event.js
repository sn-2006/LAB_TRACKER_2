'use strict';
// Abstract MonitoringEvent <- CommandEvent, FileEvent, AgentEvent.
// validate() is a template method: common checks here, type-specific checks in validatePayload().
// Deviation V5: validate(window, toleranceSeconds = 60) — the SRS tolerance (FR-ED-06) is a parameter.
const { DomainError } = require('../errors');
const { ValidationResult } = require('../value-objects/validation-result');

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

class MonitoringEvent {
  #eventId;
  #seq;
  #occurredAt;
  #receivedAt;

  constructor({ eventId, seq, occurredAt, receivedAt = null }) {
    if (new.target === MonitoringEvent) throw new DomainError('ABSTRACT_CLASS', 'MonitoringEvent is abstract');
    this.#eventId = eventId;
    this.#seq = seq;
    this.#occurredAt = new Date(occurredAt);
    this.#receivedAt = receivedAt ? new Date(receivedAt) : null;
  }

  get eventId() { return this.#eventId; }
  get seq() { return this.#seq; }
  get occurredAt() { return new Date(this.#occurredAt.getTime()); }
  get receivedAt() { return this.#receivedAt ? new Date(this.#receivedAt.getTime()) : null; }

  getType() { throw new DomainError('NOT_IMPLEMENTED', 'getType must be implemented by subclasses'); }
  toTimelineEntry() { throw new DomainError('NOT_IMPLEMENTED', 'toTimelineEntry must be implemented by subclasses'); }

  // protected hook
  validatePayload() { throw new DomainError('NOT_IMPLEMENTED', 'validatePayload must be implemented by subclasses'); }

  validate(window, toleranceSeconds = 60) {
    if (typeof this.#eventId !== 'string' || !UUID.test(this.#eventId)) return ValidationResult.fail('MALFORMED');
    if (!Number.isInteger(this.#seq) || this.#seq < 0) return ValidationResult.fail('MALFORMED');
    const t = this.#occurredAt.getTime();
    if (Number.isNaN(t)) return ValidationResult.fail('MALFORMED');
    const tol = toleranceSeconds * 1000;
    if (t < window.start.getTime() - tol || t > window.end.getTime() + tol) return ValidationResult.fail('OUT_OF_WINDOW');
    return this.validatePayload();
  }
}

module.exports = { MonitoringEvent };
