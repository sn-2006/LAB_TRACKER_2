'use strict';
// Event collection (design class: EventFactory; monitoring-agent-design §3, FR-ED-01, FR-CM-06).
// Builds envelopes { event_id, type, seq, occurred_at, agent_clock_raw, data }:
//   event_id   random UUID v4, generated at capture (the idempotency key)
//   seq        increasing per connection
//   occurred_at agent clock corrected by the offset measured against the server (FR-ED-07)
// Events whose corrected time lies outside [window start, lab end] are dropped (returns null): nothing is
// captured before monitoring starts or after the lab ends (FR-CM-06, design §7). The server re-checks.
const crypto = require('crypto');

class EventFactory {
  #connectionId;
  #nextSeq = 1;
  #clockOffsetMs;
  #now;
  #windowStart;
  #windowEnd;

  constructor({ connectionId, clockOffsetMs = 0, now = Date.now, windowStart, windowEnd }) {
    this.#connectionId = connectionId;
    this.#clockOffsetMs = clockOffsetMs;
    this.#now = now;
    this.#windowStart = windowStart ? new Date(windowStart).getTime() : -Infinity;
    this.#windowEnd = windowEnd ? new Date(windowEnd).getTime() : Infinity;
  }

  get connectionId() { return this.#connectionId; }
  setClockOffset(ms) { if (Number.isFinite(ms)) this.#clockOffsetMs = ms; }

  #stamp(type, data, rawTime = this.#now()) {
    const corrected = rawTime + this.#clockOffsetMs;
    if (corrected < this.#windowStart || corrected > this.#windowEnd) return null;
    return {
      event_id: crypto.randomUUID(),
      type,
      seq: this.#nextSeq++,
      occurred_at: new Date(corrected).toISOString(),
      agent_clock_raw: new Date(rawTime).toISOString(),
      data,
    };
  }

  // record: { time?: Date, command, cwd, exitCode, historyId, shell }; redaction: { text, redacted }
  createCommandEvent(record, redaction, { truncated = false } = {}) {
    const data = {
      command: redaction.text,
      cwd: record.cwd,
      exit_code: Number.isSafeInteger(record.exitCode) ? record.exitCode : null,
      shell: record.shell,
      history_id: Number.isSafeInteger(record.historyId) && record.historyId > 0 ? record.historyId : null,
      redacted: redaction.redacted === true,
    };
    if (truncated) data.command_truncated = true;
    const raw = record.time instanceof Date && !Number.isNaN(record.time.getTime()) ? record.time.getTime() : undefined;
    return this.#stamp('command.executed', data, raw);
  }

  // change: { type: 'baseline'|'created'|'modified'|'deleted', path, size, sha256, binary, hashSkipped }
  // Metadata only: file contents are never part of an event (Phase 7 privacy rule).
  createFileEvent(change) {
    if (change.type === 'deleted') {
      return this.#stamp('file.deleted', { path: change.path, last_sha256: change.sha256 || null });
    }
    const data = { path: change.path, size: change.size, sha256: change.sha256 || null, binary: change.binary === true };
    if (change.hashSkipped) data.hash_skipped = true;
    return this.#stamp(`file.${change.type}`, data);
  }

  createAgentEvent(type, data = {}) {
    return this.#stamp(type, data);
  }
}

module.exports = { EventFactory };
