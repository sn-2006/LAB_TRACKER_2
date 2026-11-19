'use strict';
// Per-request correlation ID (SEC-09) and access log (SEC-13).
// The access log records method, path (without query string), status, duration, client IP and
// correlation ID only: never headers (Authorization), query strings or request bodies.
const crypto = require('crypto');

function createRequestContext({ logger, accessLog = true }) {
  return (req, res, next) => {
    const started = process.hrtime.bigint();
    req.correlationId = crypto.randomUUID();
    res.setHeader('X-Correlation-Id', req.correlationId);

    if (accessLog) {
      res.on('finish', () => {
        logger.info('http.request', {
          method: req.method,
          path: req.originalUrl.split('?')[0],
          status: res.statusCode,
          duration_ms: Number((process.hrtime.bigint() - started) / 1000000n),
          ip: req.socket.remoteAddress,
          correlation_id: req.correlationId,
        });
      });
    }
    next();
  };
}

module.exports = { createRequestContext };
