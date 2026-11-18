'use strict';
// A command line entered in the agent-launched shell (FR-CM-01..05).
const { MonitoringEvent } = require('./monitoring-event');
const { EventType, ShellType, isOneOf } = require('../enums');
const { ValidationResult } = require('../value-objects/validation-result');

const MAX_COMMAND_LENGTH = 8192;

class CommandEvent extends MonitoringEvent {
  #command;
  #cwd;
  #exitCode;
  #shell;
  #historyId;
  #redacted;

  constructor({ command, cwd = '.', exitCode = null, shell, historyId = null, redacted = false, ...base }) {
    super(base);
    this.#command = command;
    this.#cwd = cwd;
    this.#exitCode = exitCode;
    this.#shell = shell;
    this.#historyId = historyId;
    this.#redacted = redacted;
  }

  get command() { return this.#command; }
  get cwd() { return this.#cwd; }
  get exitCode() { return this.#exitCode; }
  get shell() { return this.#shell; }
  get historyId() { return this.#historyId; }
  get redacted() { return this.#redacted; }

  getType() { return EventType.COMMAND; }

  validatePayload() {
    if (typeof this.#command !== 'string' || this.#command.length === 0) return ValidationResult.fail('MALFORMED');
    if (this.#command.length > MAX_COMMAND_LENGTH) return ValidationResult.fail('COMMAND_TOO_LONG');
    if (!isOneOf(ShellType, this.#shell)) return ValidationResult.fail('MALFORMED');
    return ValidationResult.ok();
  }

  toTimelineEntry() {
    return { at: this.occurredAt, kind: 'command', text: this.#command, cwd: this.#cwd, exitCode: this.#exitCode, redacted: this.#redacted };
  }
}

module.exports = { CommandEvent, MAX_COMMAND_LENGTH };
