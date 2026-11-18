'use strict';
// Legacy flat-file session logs in <repo>/sessions (moved verbatim from the former server.js).
// KNOWN DEFECT (TD-03 / S3): sessionId comes from the request body and is used in the file path
// without validation (path traversal). Fixed in Phase 4 (legacy endpoints disabled by default + validation).
const fs = require('fs');
const path = require('path');

class SessionLogFiles {
  #sessionsDir;

  constructor({ sessionsDir }) {
    this.#sessionsDir = sessionsDir;
  }

  commandLogPath(sessionId) {
    return path.join(this.#sessionsDir, `${sessionId}_commands.log`);
  }

  eventLogPath(sessionId) {
    return path.join(this.#sessionsDir, `${sessionId}.log`);
  }

  readIfExists(filePath) {
    return fs.existsSync(filePath) ? fs.readFileSync(filePath, 'utf-8') : '';
  }

  appendLine(filePath, text) {
    fs.appendFileSync(filePath, text + '\n');
  }
}

module.exports = { SessionLogFiles };
