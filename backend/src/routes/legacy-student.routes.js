'use strict';
// Legacy student endpoints used by scripts/start_lab.sh (design: LegacyStudentRoutes, «deprecated»).
// P4-4 (C4, FR-LG-01/02, SEC-06, SEC-12, D8):
//   - registered ONLY when LEGACY_STUDENT_API=true; otherwise the paths do not exist and return the
//     same default 404 as any unknown route
//   - the flag is accepted only on a loopback-only server (config), and every request from a
//     non-loopback address is answered as if the route did not exist (defence in depth)
//   - session_id must be a positive integer of an existing OPEN session; it never reaches a file
//     path otherwise (path traversal TD-03/S3 fixed)
//   - responses carry Deprecation and Sunset headers; every call is logged as a warning
// REMAINING DEFECT while enabled: no student authentication (S4/S5/TD-05). Anyone who can reach the
// loopback interface can start a session for any login ID. Fixed by the agent API (Phase 6); the
// endpoints are removed at retirement stage R3.
const { AppError, toAppError } = require('../http/app-error');
const v = require('../validation/validators');
const { MAX_SESSION_ID } = require('../utils/session-log-files');

// Planned retirement date announced to clients (RFC 8594). Placeholder until stage R3 is scheduled.
const LEGACY_SUNSET = 'Wed, 30 Jun 2027 00:00:00 GMT';
const LEGACY_PATHS = ['/api/start-session', '/api/end-session', '/api/log-command', '/api/log-file'];
const LOOPBACK_ADDRESSES = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);
const MAX_TEXT_LENGTH = 64 * 1024;

const sessionId = (value) => v.positiveInteger(value, 'session_id', { max: MAX_SESSION_ID });

function outcomeError(outcome) {
  if (outcome === 'NOT_FOUND') return new AppError(404, 'SESSION_NOT_FOUND', 'Session not found');
  if (outcome === 'CLOSED') return new AppError(409, 'SESSION_CLOSED', 'Session already ended');
  return null;
}

// Loopback only, deprecation headers, one warning per call. A request from any other address skips
// the remaining app routes (next('router')) and gets the default 404, exactly like an unknown route.
function createLegacyGuard(logger) {
  return (req, res, next) => {
    if (!LOOPBACK_ADDRESSES.has(req.socket.remoteAddress)) return next('router');
    res.setHeader('Deprecation', 'true');
    res.setHeader('Sunset', LEGACY_SUNSET);
    logger.warn('legacy.call', { path: req.originalUrl.split('?')[0], ip: req.socket.remoteAddress, correlation_id: req.correlationId });
    next();
  };
}

function registerLegacyStudentRoutes(app, { legacyStudentService, logger }) {
  app.use(LEGACY_PATHS, createLegacyGuard(logger));

  /**
   * POST /api/start-session
   * Find student, check active lab, and start student session
   */
  app.post('/api/start-session', async (req, res, next) => {
    const { login_id } = req.body;
    if (!login_id) return next(new AppError(400, 'VALIDATION', 'login_id required'));

    try {
      const result = await legacyStudentService.startSession(v.string(login_id, 'login_id', { maxLength: 128 }));
      if (result.outcome === 'NOT_REGISTERED') {
        return next(new AppError(404, 'NOT_REGISTERED', `User not registered! (${login_id})`));
      }
      if (result.outcome === 'NO_ACTIVE_LAB') {
        return next(new AppError(403, 'NO_ACTIVE_LAB', 'Lab session not active'));
      }
      if (result.outcome === 'ALREADY_ACTIVE') {
        return next(new AppError(409, 'SESSION_ALREADY_ACTIVE', 'Session already active'));
      }
      res.json({ session_id: result.sessionId });
    } catch (error) {
      next(toAppError(error, 'Database error'));
    }
  });

  /**
   * POST /api/end-session
   * Terminate a student's session
   */
  app.post('/api/end-session', async (req, res, next) => {
    const { session_id } = req.body;
    if (!session_id) return next(new AppError(400, 'VALIDATION', 'session_id required'));

    try {
      const result = await legacyStudentService.endSession(sessionId(session_id));
      const err = outcomeError(result.outcome);
      if (err) return next(err);
      res.json({ success: true });
    } catch (error) {
      next(toAppError(error, 'Database error'));
    }
  });

  /**
   * POST /api/log-command
   * Append command to session's command log
   */
  app.post('/api/log-command', async (req, res, next) => {
    const { session_id, command } = req.body;
    if (!session_id || !command) return next(new AppError(400, 'VALIDATION', 'session_id and command required'));

    try {
      const id = sessionId(session_id);
      const text = v.string(command, 'command', { maxLength: MAX_TEXT_LENGTH });
      const result = await legacyStudentService.logCommand(id, text);
      const err = outcomeError(result.outcome);
      if (err) return next(err);
      res.json({ success: true });
    } catch (error) {
      next(toAppError(error, 'File write error'));
    }
  });

  /**
   * POST /api/log-file
   * Append file tracking data to session log
   */
  app.post('/api/log-file', async (req, res, next) => {
    const { session_id, content } = req.body;
    if (!session_id || !content) return next(new AppError(400, 'VALIDATION', 'session_id and content required'));

    try {
      const id = sessionId(session_id);
      const text = v.string(content, 'content', { maxLength: MAX_TEXT_LENGTH });
      const result = await legacyStudentService.logFileEvent(id, text);
      const err = outcomeError(result.outcome);
      if (err) return next(err);
      res.json({ success: true });
    } catch (error) {
      next(toAppError(error, 'File write error'));
    }
  });
}

module.exports = { registerLegacyStudentRoutes, createLegacyGuard, LEGACY_PATHS, LEGACY_SUNSET };
