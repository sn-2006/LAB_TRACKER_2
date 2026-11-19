'use strict';
// Teacher authentication middleware (design: AuthMiddleware; role checks are added in P4-7).
// P4-2: failures go through the central error handler. Messages unchanged; codes added (SEC-09).
const { AppError } = require('../http/app-error');

function createRequireAuth(tokenService) {
  // Middleware to protect routes
  return (req, res, next) => {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return next(new AppError(401, 'UNAUTHORIZED', 'Unauthorized'));
    }
    const token = authHeader.split(' ')[1];
    try {
      const payload = tokenService.verify(token);
      req.user = payload;
      next();
    } catch (error) {
      const code = error && error.name === 'TokenExpiredError' ? 'TOKEN_EXPIRED' : 'INVALID_TOKEN';
      return next(new AppError(401, code, 'Invalid or expired token'));
    }
  };
}

module.exports = { createRequireAuth };
