'use strict';
// Structured server log: one JSON object per line on stdout (info/warn) or stderr (error).
// Callers must never pass passwords, tokens, secrets or request bodies (SEC-13, SEC-14).
// The console is looked up at call time so tests can capture output.

function createLogger({ now = () => new Date() } = {}) {
  const write = (level, event, fields) => {
    const line = JSON.stringify({ time: now().toISOString(), level, event, ...fields });
    if (level === 'error') console.error(line);
    else console.log(line);
  };
  return Object.freeze({
    info: (event, fields = {}) => write('info', event, fields),
    warn: (event, fields = {}) => write('warn', event, fields),
    error: (event, fields = {}) => write('error', event, fields),
  });
}

module.exports = { createLogger };
