'use strict';
// Legacy flat-file session logs in <repo>/sessions (moved verbatim from the former server.js).
// P4-4 (TD-03 / S3 / SEC-06 fixed): a log path is built only from a strictly validated positive
// integer session ID, and the resolved path must be a direct child of the sessions directory.
// Anything else throws InvalidSessionIdError before the filesystem is touched (reads and writes).
const fs = require('fs');
const path = require('path');

const MAX_SESSION_ID = 2147483647; // student_lab_sessions.student_lab_id is SERIAL (INTEGER)

class InvalidSessionIdError extends Error {
  constructor() {
    super('Invalid session ID for a log file path');
    this.name = 'InvalidSessionIdError';
    this.code = 'INVALID_SESSION_ID';
  }
}

// Accepts a JSON integer or a string of digits without sign, leading zero, spaces or separators.
function parseSessionId(value) {
  let n = null;
  if (typeof value === 'number' && Number.isInteger(value)) n = value;
  else if (typeof value === 'string' && /^[1-9]\d{0,9}$/.test(value)) n = Number(value);
  if (n === null || n < 1 || n > MAX_SESSION_ID) throw new InvalidSessionIdError();
  return n;
}

class SessionLogFiles {
  #sessionsDir;

  constructor({ sessionsDir }) {
    this.#sessionsDir = path.resolve(sessionsDir);
  }

  commandLogPath(sessionId) {
    return this.#pathFor(sessionId, '_commands.log');
  }

  eventLogPath(sessionId) {
    return this.#pathFor(sessionId, '.log');
  }

  // Phase 8 (NFR-PERF-08, TD-34): asynchronous read for request handlers; '' when the file does not exist.
  async readIfExistsAsync(filePath) {
    this.#assertInside(filePath);
    try {
      return await fs.promises.readFile(filePath, 'utf-8');
    } catch (error) {
      if (error && error.code === 'ENOENT') return '';
      throw error;
    }
  }

  // Synchronous variants: tests/tools only, never in request handlers (NFR-PERF-08 static check).
  readIfExists(filePath) {
    this.#assertInside(filePath);
    return fs.existsSync(filePath) ? fs.readFileSync(filePath, 'utf-8') : '';
  }

  appendLine(filePath, text) {
    this.#assertInside(filePath);
    fs.appendFileSync(filePath, text + '\n');
  }

  // Phase 8 (NFR-PERF-08): asynchronous append used by the legacy log endpoints.
  async appendLineAsync(filePath, text) {
    this.#assertInside(filePath);
    await fs.promises.appendFile(filePath, text + '\n');
  }

  #pathFor(sessionId, suffix) {
    const filePath = path.resolve(this.#sessionsDir, `${parseSessionId(sessionId)}${suffix}`);
    this.#assertInside(filePath);
    return filePath;
  }

  // Defence in depth: only direct children of the sessions directory are ever read or written.
  #assertInside(filePath) {
    const rel = path.relative(this.#sessionsDir, path.resolve(filePath));
    if (!rel || rel.startsWith('..') || path.isAbsolute(rel) || rel.includes('/') || rel.includes('\\')) {
      throw new InvalidSessionIdError();
    }
  }
}

module.exports = { SessionLogFiles, InvalidSessionIdError, parseSessionId, MAX_SESSION_ID };
