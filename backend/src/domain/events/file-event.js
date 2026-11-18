'use strict';
// A workspace file change (FR-FM-01..04). Paths are workspace-relative with forward slashes.
const { MonitoringEvent } = require('./monitoring-event');
const { EventType, FileChangeType, isOneOf } = require('../enums');
const { ValidationResult } = require('../value-objects/validation-result');

// Relative, forward-slash path without "..", absolute or drive prefixes (PRIV-02).
function isSafeRelativePath(p) {
  if (typeof p !== 'string' || p.length === 0) return false;
  if (p.startsWith('/') || p.includes('\\') || /^[A-Za-z]:/.test(p)) return false;
  return !p.split('/').some((segment) => segment === '..' || segment === '');
}

class FileEvent extends MonitoringEvent {
  #changeType;
  #relativePath;
  #sizeBytes;
  #sha256;
  #content;
  #truncated;
  #binary;

  constructor({ changeType, relativePath, sizeBytes = 0, sha256 = null, content = null, truncated = false, binary = false, ...base }) {
    super(base);
    this.#changeType = changeType;
    this.#relativePath = relativePath;
    this.#sizeBytes = sizeBytes;
    this.#sha256 = sha256;
    this.#content = content;
    this.#truncated = truncated;
    this.#binary = binary;
  }

  get changeType() { return this.#changeType; }
  get relativePath() { return this.#relativePath; }
  get sizeBytes() { return this.#sizeBytes; }
  get sha256() { return this.#sha256; }
  get content() { return this.#content; }
  get truncated() { return this.#truncated; }
  get binary() { return this.#binary; }

  getType() { return EventType.FILE; }

  validatePayload() {
    if (!isOneOf(FileChangeType, this.#changeType)) return ValidationResult.fail('MALFORMED');
    if (!isSafeRelativePath(this.#relativePath)) return ValidationResult.fail('PATH_OUTSIDE_WORKSPACE');
    return ValidationResult.ok();
  }

  toTimelineEntry() {
    return {
      at: this.occurredAt, kind: 'file', text: `${this.#changeType.toLowerCase()} ${this.#relativePath}`,
      path: this.#relativePath, content: this.#content, truncated: this.#truncated, binary: this.#binary,
    };
  }
}

module.exports = { FileEvent, isSafeRelativePath };
