'use strict';
// Authentication + role authorisation middleware (design: AuthMiddleware.requireRole; SEC-03).
//   no / malformed Authorization header      -> 401 UNAUTHORIZED   "Unauthorized"
//   invalid signature, algorithm, iss or aud -> 401 INVALID_TOKEN  "Invalid or expired token"
//   expired                                  -> 401 TOKEN_EXPIRED  "Invalid or expired token"
//   valid token without a role (issued before Phase 4) -> 401 INVALID_TOKEN (the dashboard logs out)
//   valid token with a different role        -> 403 FORBIDDEN_ROLE "Forbidden"
const { AppError } = require('../http/app-error');
const { TokenRole } = require('../services/token.service');
const { revokedError } = require('../services/participation.service');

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

// Lab Assistant routes (Phase 9C): valid lab_assistant token AND an active account; the laboratory comes
// from the database record on EVERY request (reassignment/deactivation apply at once). Sets req.assistant
// = { assistant_id, login_id, name, lab_id }. Other roles -> 403 FORBIDDEN_ROLE; inactive account -> 401.
function createRequireAssistant(tokenService, assistantRepo) {
  const requireRole = createRequireRole(tokenService, TokenRole.LAB_ASSISTANT);
  return (req, res, next) => requireRole(req, res, async (err) => {
    if (err) return next(err);
    try {
      const assistant = Number.isInteger(req.user.assistant_id) ? await assistantRepo.findActiveById(req.user.assistant_id) : null;
      if (!assistant) return next(new AppError(401, 'ACCOUNT_DISABLED', 'Account disabled or not found'));
      req.assistant = assistant;
      next();
    } catch (error) {
      next(new AppError(500, 'INTERNAL_ERROR', 'Database error', { cause: error }));
    }
  });
}

// Student routes (requires valid student role AND active connection binding; SEC-03, SEC-04).
function createRequireStudentAuth(tokenService, participationRepo) {
  return async (req, res, next) => {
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
    if (!payload || payload.role !== TokenRole.STUDENT) {
      return next(new AppError(403, 'FORBIDDEN_ROLE', 'Forbidden'));
    }
    if (!payload.connection_id) {
      return next(new AppError(401, 'INVALID_TOKEN', 'Token missing connection binding'));
    }

    if (participationRepo) {
      try {
        const connState = await participationRepo.findConnectionState(payload.connection_id);
        if (!connState || !connState.isOpen) {
          return next(revokedError(connState && connState.closeReason));
        }
      } catch (error) {
        return next(new AppError(500, 'INTERNAL_ERROR', 'Database error', { cause: error }));
      }
    }

    req.user = payload;
    next();
  };
}

module.exports = { createRequireAuth, createRequireRole, createRequireStudentAuth, createRequireAssistant };
