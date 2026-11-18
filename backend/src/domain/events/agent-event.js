'use strict';
// Agent lifecycle facts and monitoring gaps (FR-FM-08).
const { MonitoringEvent } = require('./monitoring-event');
const { EventType, AgentEventKind, isOneOf } = require('../enums');
const { ValidationResult } = require('../value-objects/validation-result');

class AgentEvent extends MonitoringEvent {
  #kind;
  #detail;

  constructor({ kind, detail = '', ...base }) {
    super(base);
    this.#kind = kind;
    this.#detail = detail;
  }

  get kind() { return this.#kind; }
  get detail() { return this.#detail; }

  getType() { return EventType.AGENT; }

  validatePayload() {
    return isOneOf(AgentEventKind, this.#kind) ? ValidationResult.ok() : ValidationResult.fail('UNKNOWN_TYPE');
  }

  toTimelineEntry() {
    return { at: this.occurredAt, kind: 'agent', text: `${this.#kind.toLowerCase()}${this.#detail ? ': ' + this.#detail : ''}` };
  }
}

module.exports = { AgentEvent };
