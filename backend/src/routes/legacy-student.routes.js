'use strict';
// Legacy student endpoints used by scripts/start_lab.sh (design: LegacyStudentRoutes, «deprecated»).
// Still enabled in Phase 3; disabled by default in Phase 4 (C4) and removed at retirement stage R3.
// KNOWN DEFECTS: unauthenticated (S4/TD-05), path traversal via session_id (S3/TD-03),
// internal error messages returned to clients (S7). All addressed in Phase 4.

function registerLegacyStudentRoutes(app, { legacyStudentService }) {
  /**
   * POST /api/start-session
   * Find student, check active lab, and start student session
   */
  app.post('/api/start-session', async (req, res) => {
    const { login_id } = req.body;
    if (!login_id) return res.status(400).json({ error: 'login_id required' });

    try {
      const result = await legacyStudentService.startSession(login_id);
      if (result.outcome === 'NOT_REGISTERED') {
        return res.status(404).json({ error: `User not registered! (${login_id})` });
      }
      if (result.outcome === 'NO_ACTIVE_LAB') {
        return res.status(403).json({ error: 'Lab session not active' });
      }
      if (result.outcome === 'ALREADY_ACTIVE') {
        return res.status(409).json({ error: 'Session already active' });
      }
      res.json({ session_id: result.sessionId });
    } catch (error) {
      res.status(500).json({ error: 'Database error', details: error.message });
    }
  });

  /**
   * POST /api/end-session
   * Terminate a student's session
   */
  app.post('/api/end-session', async (req, res) => {
    const { session_id } = req.body;
    if (!session_id) return res.status(400).json({ error: 'session_id required' });

    try {
      await legacyStudentService.endSession(session_id);
      res.json({ success: true });
    } catch (error) {
      res.status(500).json({ error: 'Database error' });
    }
  });

  /**
   * POST /api/log-command
   * Append command to session's command log
   */
  app.post('/api/log-command', async (req, res) => {
    const { session_id, command } = req.body;
    if (!session_id || !command) return res.status(400).json({ error: 'session_id and command required' });

    try {
      legacyStudentService.logCommand(session_id, command);
      res.json({ success: true });
    } catch (error) {
      res.status(500).json({ error: 'File write error', details: error.message });
    }
  });

  /**
   * POST /api/log-file
   * Append file tracking data to session log
   */
  app.post('/api/log-file', async (req, res) => {
    const { session_id, content } = req.body;
    if (!session_id || !content) return res.status(400).json({ error: 'session_id and content required' });

    try {
      legacyStudentService.logFileEvent(session_id, content);
      res.json({ success: true });
    } catch (error) {
      res.status(500).json({ error: 'File write error', details: error.message });
    }
  });
}

module.exports = { registerLegacyStudentRoutes };
