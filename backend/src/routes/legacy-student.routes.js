'use strict';
// Legacy student endpoints used by scripts/start_lab.sh (design: LegacyStudentRoutes, «deprecated»).
// Still enabled in Phase 3; disabled by default in Phase 4 (C4) and removed at retirement stage R3.
// KNOWN DEFECTS: unauthenticated (S4/TD-05), path traversal via session_id (S3/TD-03),
// internal error messages returned to clients (S7, fixed in P4-2: errors via the central handler).
// The others are addressed in P4-4.
const { AppError } = require('../http/app-error');

function registerLegacyStudentRoutes(app, { legacyStudentService }) {
  /**
   * POST /api/start-session
   * Find student, check active lab, and start student session
   */
  app.post('/api/start-session', async (req, res, next) => {
    const { login_id } = req.body;
    if (!login_id) return next(new AppError(400, 'VALIDATION', 'login_id required'));

    try {
      const result = await legacyStudentService.startSession(login_id);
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
      next(new AppError(500, 'INTERNAL_ERROR', 'Database error', { cause: error }));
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
      await legacyStudentService.endSession(session_id);
      res.json({ success: true });
    } catch (error) {
      next(new AppError(500, 'INTERNAL_ERROR', 'Database error', { cause: error }));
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
      legacyStudentService.logCommand(session_id, command);
      res.json({ success: true });
    } catch (error) {
      next(new AppError(500, 'INTERNAL_ERROR', 'File write error', { cause: error }));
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
      legacyStudentService.logFileEvent(session_id, content);
      res.json({ success: true });
    } catch (error) {
      next(new AppError(500, 'INTERNAL_ERROR', 'File write error', { cause: error }));
    }
  });
}

module.exports = { registerLegacyStudentRoutes };
