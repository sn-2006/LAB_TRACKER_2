'use strict';
// TEMPORARY (Phase 3 step R1 only): all route handlers moved VERBATIM from the former server.js.
// Split into per-area routers in step R3. Only change: `path.join(__dirname, '../sessions'` became
// `path.join(sessionsDir` (same absolute path, injected from config).
const fs = require('fs');
const path = require('path');
const jwt = require('jsonwebtoken');

function registerLegacyAllRoutes(app, { pool, jwtSecret: JWT_SECRET, sessionsDir }) {
  // Middleware to protect routes
  const requireAuth = (req, res, next) => {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ error: 'Unauthorized' });
    }
    const token = authHeader.split(' ')[1];
    try {
      const payload = jwt.verify(token, JWT_SECRET);
      req.user = payload;
      next();
    } catch (error) {
      return res.status(401).json({ error: 'Invalid or expired token' });
    }
  };

  /**
   * POST /api/login
   * Authenticate teacher and return JWT
   */
  app.post('/api/login', async (req, res) => {
    const { login_id, password } = req.body;
    if (!login_id || !password) return res.status(400).json({ error: 'login_id and password required' });

    try {
      const result = await pool.query(
        'SELECT teacher_id, login_id, name, password FROM teachers WHERE login_id = $1',
        [login_id]
      );

      if (result.rowCount === 0) {
        return res.status(401).json({
          error: 'Invalid credentials'
        });
      }

      const teacher = result.rows[0];

      if (teacher.password !== password) {
        return res.status(401).json({
          error: 'Invalid credentials'
        });
      }
      const token = jwt.sign(
        { teacher_id: teacher.teacher_id, login_id: teacher.login_id, name: teacher.name },
        JWT_SECRET,
        { expiresIn: '12h' }
      );
      res.json({ token, teacher: { login_id: teacher.login_id, name: teacher.name } });
    } catch (error) {
      res.status(500).json({ error: 'Database error' });
    }
  });

  /**
   * GET /api/me
   * Validate token and return user details
   */
  app.get('/api/me', requireAuth, (req, res) => {
    res.json({ teacher: req.user });
  });

  // Helper to check DB connection
  app.get('/api/health', async (req, res) => {
    try {
      const time = await pool.query('SELECT NOW()');
      res.json({ status: 'ok', db_time: time.rows[0].now });
    } catch (error) {
      res.status(500).json({ status: 'error', message: error.message });
    }
  });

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

  /**
   * POST /api/lab/start
   * Ensure a lab session is marked active
   */
  app.post('/api/lab/start', requireAuth, async (req, res) => {
    const { lab_id } = req.body;
    if (!lab_id) return res.status(400).json({ error: 'lab_id required' });
    try {
      const result = await pool.query(`
        UPDATE lab_sessions SET is_active = TRUE WHERE lab_id = $1 RETURNING *;
      `, [lab_id]);
      res.json({ message: 'Lab started', lab: result.rows[0] });
    } catch (error) {
      res.status(500).json({ error: 'Database update failed' });
    }
  });

  /**
   * POST /api/lab/stop
   * Terminate active lab session
   */
  app.post('/api/lab/stop', requireAuth, async (req, res) => {
    const { lab_id } = req.body;
    if (!lab_id) return res.status(400).json({ error: 'lab_id required' });
    try {
      const result = await pool.query(`
        UPDATE lab_sessions SET is_active = FALSE WHERE lab_id = $1 RETURNING *;
      `, [lab_id]);
      res.json({ message: 'Lab stopped', lab: result.rows[0] });
    } catch (error) {
      res.status(500).json({ error: 'Database update failed' });
    }
  });

  /**
   * POST /api/time-adjustment
   * Add a time adjustment overriding regular constraints
   */
  app.post('/api/time-adjustment', requireAuth, async (req, res) => {
    const { usn, lab_id, new_start_time, new_end_time, reason } = req.body;
    if (!usn || !lab_id) return res.status(400).json({ error: 'Missing required parameters' });

    try {
      const result = await pool.query(`
        INSERT INTO time_adjustments (usn, lab_id, new_start_time, new_end_time, reason) 
        VALUES ($1, $2, $3, $4, $5) RETURNING *;
      `, [usn, lab_id, new_start_time, new_end_time, reason]);
      res.json({ message: 'Time adjustment applied', adjustment: result.rows[0] });
    } catch (error) {
      res.status(500).json({ error: 'Database insert failed' });
    }
  });

  /**
   * POST /api/start-lab
   * Schedule or immediately start a lab session.
   * Body: { duration: number (minutes), scheduled_start?: ISO datetime string }
   * If scheduled_start is omitted, session starts immediately (NOW()).
   */
  app.post('/api/start-lab', requireAuth, async (req, res) => {
    const { duration, scheduled_start } = req.body;
    if (!duration) return res.status(400).json({ error: 'duration (in minutes) required' });
    try {
      // If scheduled_start provided, use it; otherwise start now
      const startExpr = scheduled_start ? `'${new Date(scheduled_start).toISOString()}'::TIMESTAMPTZ` : 'NOW()';
      const result = await pool.query(`
        INSERT INTO active_lab_sessions (lab_id, start_time, end_time, is_active)
        VALUES (1, ${startExpr}, ${startExpr} + $1::INTERVAL, TRUE)
        RETURNING *;
      `, [`${duration} minutes`]);
      const session = result.rows[0];
      const now = new Date();
      const startAt = new Date(session.start_time);
      const status = startAt <= now ? 'active' : 'scheduled';
      res.json({ message: status === 'active' ? 'Lab session started' : 'Lab session scheduled', session, status });
    } catch (error) {
      res.status(500).json({ error: 'Failed to schedule lab session', details: error.message });
    }
  });

  /**
   * POST /api/end-lab
   * Terminate current or upcoming session (early cancellation)
   */
  app.post('/api/end-lab', requireAuth, async (req, res) => {
    try {
      // End any session that is currently running OR scheduled (is_active=TRUE)
      const result = await pool.query(`
        UPDATE active_lab_sessions 
        SET is_active = FALSE, end_time = NOW() 
        WHERE is_active = TRUE AND end_time > NOW()
        RETURNING *;
      `);

      await pool.query(`
        UPDATE student_lab_sessions 
        SET logout_time = NOW() 
        WHERE logout_time IS NULL;
      `);

      res.json({ message: 'Lab session ended', session: result.rows[0] || null });
    } catch (error) {
      res.status(500).json({ error: 'Failed to end lab session' });
    }
  });

  /**
   * GET /api/current-lab
   * Time-driven: returns session if NOW() is within [start_time, end_time].
   * Sessions auto-activate and auto-expire based on schedule — no manual flag needed.
   */
  app.get('/api/current-lab', async (req, res) => {
    try {
      const result = await pool.query(`
        SELECT * FROM active_lab_sessions 
        WHERE is_active = TRUE
          AND NOW() >= start_time
          AND NOW() <= end_time
        ORDER BY lab_session_id DESC LIMIT 1;
      `);
      res.json(result.rows[0] || null);
    } catch (error) {
      res.status(500).json({ error: 'Failed to fetch current lab session' });
    }
  });

  /**
   * GET /api/next-lab
   * Returns the nearest upcoming scheduled session (start_time in the future).
   * Used by UI to show a countdown before session begins.
   */
  app.get('/api/next-lab', requireAuth, async (req, res) => {
    try {
      const result = await pool.query(`
        SELECT * FROM active_lab_sessions 
        WHERE is_active = TRUE
          AND start_time > NOW()
        ORDER BY start_time ASC LIMIT 1;
      `);
      res.json(result.rows[0] || null);
    } catch (error) {
      res.status(500).json({ error: 'Failed to fetch next lab session' });
    }
  });

  /**
   * GET /api/attendance
   * List of students present till end of session
   */
  app.get('/api/attendance', requireAuth, async (req, res) => {
    try {
      const result = await pool.query(`
        SELECT DISTINCT s.usn, st.name 
        FROM student_lab_sessions s 
        JOIN students st ON s.usn = st.usn 
        JOIN active_lab_sessions l ON l.lab_session_id = (
          SELECT lab_session_id FROM active_lab_sessions ORDER BY lab_session_id DESC LIMIT 1
        ) 
        WHERE s.login_time <= l.end_time AND (s.logout_time >= l.end_time OR s.logout_time IS NULL);
      `);
      res.json(result.rows);
    } catch (error) {
      res.status(500).json({ error: 'Failed to fetch attendance', details: error.message });
    }
  });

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

module.exports = { registerLegacyAllRoutes };
