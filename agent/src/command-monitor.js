'use strict';
// Command monitoring (design class: CommandMonitor; seq-02; FR-CM-01..07).
// Tails the spool file written by the shell hook, parses records with the shell adapter, drops repeats of
// the same history number, redacts secrets, normalises the working directory and emits command records.
// The cwd is recorded relative to the workspace ('.' = workspace root) or as '<outside workspace>' (OD-18):
// absolute paths outside the workspace (home directory names etc.) are not sent.
const fs = require('fs');
const { OUTSIDE_WORKSPACE, LIMITS } = require('./constants');
const { relativeInside } = require('./paths');

class CommandMonitor {
  #adapter;
  #redactor;
  #spool;
  #workspace;
  #emit;
  #pollMs;
  #offset = 0;
  #partial = '';
  #timer = null;
  #lastHistoryId = null;
  #badLines = 0;

  // emit(record, redaction, { truncated }) for each new command
  constructor({ adapter, redactor, spoolPath, workspace, emit, pollMs = 500 }) {
    this.#adapter = adapter;
    this.#redactor = redactor;
    this.#spool = spoolPath;
    this.#workspace = workspace;
    this.#emit = emit;
    this.#pollMs = pollMs;
  }

  get badLines() { return this.#badLines; }

  start() {
    // A fresh spool per agent run; records of an earlier run were already processed or belong to it.
    fs.writeFileSync(this.#spool, '', { mode: 0o600 });
    this.#offset = 0;
    this.#timer = setInterval(() => this.drain(), this.#pollMs);
    if (typeof this.#timer.unref === 'function') this.#timer.unref();
  }

  // Reads and processes everything appended since the last read.
  drain() {
    let fd;
    try { fd = fs.openSync(this.#spool, 'r'); } catch { return 0; }
    let count = 0;
    try {
      const size = fs.fstatSync(fd).size;
      if (size < this.#offset) { this.#offset = 0; this.#partial = ''; } // truncated by someone: restart
      if (size === this.#offset) return 0;
      const buf = Buffer.alloc(size - this.#offset);
      fs.readSync(fd, buf, 0, buf.length, this.#offset);
      this.#offset = size;
      const text = this.#partial + buf.toString('utf8');
      const lines = text.split('\n');
      this.#partial = lines.pop();
      for (const line of lines) if (line.trim() && this.#onLine(line)) count++;
    } finally {
      fs.closeSync(fd);
    }
    return count;
  }

  #onLine(line) {
    const record = this.#adapter.parseRecord(line);
    if (!record) { this.#badLines++; return false; }
    if (record.historyId !== null && record.historyId === this.#lastHistoryId) return false; // FR-CM-07
    this.#lastHistoryId = record.historyId;
    const rel = record.cwd ? relativeInside(this.#workspace, record.cwd) : null;
    record.cwd = rel === null ? OUTSIDE_WORKSPACE : rel;
    let truncated = false;
    if (record.command.length > LIMITS.commandMaxChars) { record.command = record.command.slice(0, LIMITS.commandMaxChars); truncated = true; }
    const redaction = this.#redactor.redact(record.command);
    if (redaction.text.length > LIMITS.commandMaxChars) { redaction.text = redaction.text.slice(0, LIMITS.commandMaxChars); truncated = true; }
    this.#emit(record, redaction, { truncated });
    return true;
  }

  stop() {
    if (this.#timer) clearInterval(this.#timer);
    this.#timer = null;
    return this.drain(); // final drain (design: STOPPING)
  }
}

module.exports = { CommandMonitor };
