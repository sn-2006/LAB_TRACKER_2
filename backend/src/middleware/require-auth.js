'use strict';
// Authentication + role authorisation middleware (design: AuthMiddleware.requireRole; SEC-03).
//   no / malformed Authorization header      -> 401 UNAUTHORIZED   "Unauthorized"
//   invalid signature, algorithm, iss or aud -> 401 INVALID_TOKEN  "Invalid or expired token"
//   expired                                  -> 401 TOKEN_EXPIRED  "Invalid or expired token"
//   valid token without a role (issued before Phase 4) -> 401 INVALID_TOKEN (the dashboard logs out)
//   valid token with a different role        -> 403 FORBIDDEN_ROLE "Forbidden"
const { AppError } = require('../http/app-error');
const { TokenRole } = require('../services/token.service');

function createRequireRole(tokenService, role) {
  if (!Object.values(TokenRole).includes(role)) throw new Error(`Unknown role: ${role}`);
  return (req, res, next) => {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return next(new AppError(401, 'UNAUTHORIZED', 'Unauthorized'));
    }
    const token = authHeader.split(' ')[1];
    let payload;
    try {
      payload = tokenService.verify(token);
    } catch (error) {
      const code = error && error.name === 'TokenExpiredError' ? 'TOKEN_EXPIRED' : 'INVALID_TOKEN';
      return next(new AppError(401, code, 'Invalid or expired token'));
    }
    if (!payload || typeof payload.role !== 'string') {
      return next(new AppError(401, 'INVALID_TOKEN', 'Invalid or expired token'));
    }
    if (payload.role !== role) {
      return next(new AppError(403, 'FORBIDDEN_ROLE', 'Forbidden'));
    }
    req.user = payload;
    next();
  };
}

// Teacher-only routes (all protected routes today).
function createRequireAuth(tokenService) {
  return createRequireRole(tokenService, TokenRole.TEACHER);
}

module.exports = { createRequireAuth, createRequireRole };
