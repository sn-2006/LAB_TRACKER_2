'use strict';
// Legacy student endpoints used by scripts/start_lab.sh (design: LegacyStudentRoutes, «deprecated»).
// Still enabled in Phase 3; disabled by default in Phase 4 (C4), removed at stage R3.
// Phase 3: handlers moved verbatim from the former server.js (golden-master verified).
const fs = require('fs');
const path = require('path');

function registerLegacyStudentRoutes(app, { pool, sessionsDir }) {
  /**
   * POST /api/start-session
   * Find student, check active lab, and start student session
   */
  app.post('/api/start-session', async (req, res) => {
    const { login_id } = req.body;
    if (!login_id) return res.status(400).json({ error: 'login_id required' });

    try {
      // 1. Find student
      const studentRes = await pool.query("SELECT usn FROM students WHERE login_id = $1", [login_id]);
      if (studentRes.rowCount === 0) {
        return res.status(404).json({ error: `User not registered! (${login_id})` });
      }
      const usn = studentRes.rows[0].usn;

      // 2. Check if lab session is active
      const labActiveRes = await pool.query("SELECT COUNT(*) FROM active_lab_sessions WHERE NOW() BETWEEN start_time AND end_time AND is_active = TRUE");
      if (parseInt(labActiveRes.rows[0].count) === 0) {
        return res.status(403).json({ error: 'Lab session not active' });
      }

      // 3. Prevent duplicate sessions
      const activeSessRes = await pool.query("SELECT student_lab_id FROM student_lab_sessions WHERE usn = $1 AND logout_time IS NULL", [usn]);
      if (activeSessRes.rowCount > 0) {
        return res.status(409).json({ error: 'Session already active' });
      }

      // 4. Session Creation
      const insertRes = await pool.query(`
        INSERT INTO student_lab_sessions (usn, lab_id, login_time)
        VALUES ($1, 1, NOW())
        RETURNING student_lab_id;
      `, [usn]);
      const session_id = insertRes.rows[0].student_lab_id;

      // 5. Update log path
      const logPath = path.join(sessionsDir, `${session_id}.log`);
      await pool.query("UPDATE student_lab_sessions SET session_log_file_path = $1 WHERE student_lab_id = $2", [logPath, session_id]);

      res.json({ session_id });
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
      await pool.query("UPDATE student_lab_sessions SET logout_time = NOW() WHERE student_lab_id = $1", [session_id]);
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
      const commandLogPath = path.join(sessionsDir, `${session_id}_commands.log`);
      fs.appendFileSync(commandLogPath, command + '\n');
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
      const logFilePath = path.join(sessionsDir, `${session_id}.log`);
      fs.appendFileSync(logFilePath, content + '\n');
      res.json({ success: true });
    } catch (error) {
      res.status(500).json({ error: 'File write error', details: error.message });
    }
  });
}

module.exports = { registerLegacyStudentRoutes };
