'use strict';
// Graceful shutdown (P4-1): stop accepting connections, close the database pool, then exit.
// A timer forces the exit if open connections (e.g. dashboard keep-alive) do not close in time.
// `beforePoolEnd` (optional, async): stops background work that uses the pool (Phase 6: expiry timer).

function createShutdown({ server, pool, log = console.log, exit = process.exit, timeoutMs = 10000, beforePoolEnd = async () => {} }) {
  let started = false;

  return function shutdown(signal) {
    if (started) return;
    started = true;
    log(`${signal} received: shutting down`);

    const timer = setTimeout(() => {
      log('Shutdown timed out: forcing exit');
      exit(1);
    }, timeoutMs);
    if (typeof timer.unref === 'function') timer.unref();

    if (typeof server.closeIdleConnections === 'function') server.closeIdleConnections();
    server.close(async () => {
      try {
        await beforePoolEnd();
        await pool.end();
        clearTimeout(timer);
        exit(0);
      } catch (error) {
        log(`Error while closing the database pool: ${error.message}`);
        clearTimeout(timer);
        exit(1);
      }
    });
  };
}

module.exports = { createShutdown };
