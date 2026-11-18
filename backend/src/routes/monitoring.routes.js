'use strict';
// Teacher monitoring routes (design: MonitoringRoutes).
// Phase 3: handlers moved verbatim from the former server.js (golden-master verified).
const fs = require('fs');
const path = require('path');

function registerMonitoringRoutes(app, { pool, requireAuth, sessionsDir }) {
  /**
   * GET /api/active-sessions
   * List active lab sessions and connected students with real-time logs
   */
  app.get('/api/active-sessions', requireAuth, async (req, res) => {
    try {
      const result = await pool.query(`
        SELECT DISTINCT ON (s.usn)
          s.usn,
          s.name,
          sls.student_lab_id AS session_id,
          sls.login_time
        FROM student_lab_sessions sls
        JOIN students s ON s.usn = sls.usn
        WHERE sls.logout_time IS NULL
        ORDER BY s.usn, sls.login_time DESC;
      `);

      const sessions = result.rows.map(session => {
        const sessionId = session.session_id;
        const commandFile = path.join(sessionsDir, `${sessionId}_commands.log`);
        const logFile = path.join(sessionsDir, `${sessionId}.log`);

        console.log("Reading:", commandFile, logFile);

        let terminal = "";
        let files = "";

        if (fs.existsSync(commandFile)) {
          terminal = fs.readFileSync(commandFile, 'utf-8');
        }
        if (fs.existsSync(logFile)) {
          files = fs.readFileSync(logFile, 'utf-8');
        }

        return {
          ...session,
          terminal,
          files
        };
      });

      res.json(sessions);
    } catch (error) {
      res.status(500).json({ error: 'Database query failed' });
    }
  });
}

module.exports = { registerMonitoringRoutes };
