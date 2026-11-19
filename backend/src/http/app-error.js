'use strict';
// Error carrying an HTTP status, a machine-readable code and a client-safe message (SEC-09).
//   cause      (optional) the internal error: logged server-side, NEVER sent to the client
//   extraBody  (optional) additional client-safe fields kept for contract compatibility
//              (e.g. `status: "error"` on GET /api/health)

class AppError extends Error {
  constructor(status, code, message, { cause, extraBody } = {}) {
    super(message);
    this.name = 'AppError';
    this.status = status;
    this.code = code;
    if (cause !== undefined) this.cause = cause;
    if (extraBody !== undefined) this.extraBody = Object.freeze({ ...extraBody });
  }
}

module.exports = { AppError };
