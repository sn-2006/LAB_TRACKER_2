'use strict';
// Central error handler (SEC-09). Every error response has the body
//   { error: <client-safe message>, code: <MACHINE_CODE>, correlation_id: <uuid> }
// Internal details (exception messages, SQL errors, stack traces) are logged server-side with the
// same correlation ID and never sent to the client.
const { AppError } = require('../http/app-error');

// Errors raised by express.json() (body-parser) carry a `type`.
function fromBodyParser(err) {
  switch (err.type) {
    case 'entity.parse.failed': return new AppError(400, 'MALFORMED_JSON', 'Malformed JSON body');
    case 'entity.too.large': return new AppError(413, 'PAYLOAD_TOO_LARGE', 'Request body too large');
    case 'encoding.unsupported':
    case 'charset.unsupported': return new AppError(415, 'UNSUPPORTED_ENCODING', 'Unsupported request encoding');
    default:
      if (Number.isInteger(err.status) && err.status >= 400 && err.status < 500) {
        return new AppError(err.status, 'BAD_REQUEST', 'Bad request');
      }
      return null;
  }
}

function createErrorHandler({ logger }) {
  // Express recognises error handlers by their four parameters.
  // eslint-disable-next-line no-unused-vars
  return (err, req, res, next) => {
    const appError = err instanceof AppError
      ? err
      : (err && err.type && fromBodyParser(err)) || new AppError(500, 'INTERNAL_ERROR', 'Internal server error', { cause: err });

    if (appError.status >= 500) {
      const cause = appError.cause || (appError === err ? null : err);
      logger.error('http.error', {
        correlation_id: req.correlationId,
        method: req.method,
        path: req.originalUrl.split('?')[0],
        status: appError.status,
        code: appError.code,
        error_name: cause ? cause.name : appError.name,
        error_message: cause ? cause.message : appError.message,
        ...(cause && cause.code ? { error_code: cause.code } : {}),
      });
    }

    if (res.headersSent) return; // nothing more can be sent safely; connection is closed by Express
    res.status(appError.status).json({
      ...(appError.extraBody || {}),
      error: appError.message,
      code: appError.code,
      correlation_id: req.correlationId,
    });
  };
}

module.exports = { createErrorHandler };
