'use strict';
// Lab occurrence routes (design: LabRoutes). Also hosts the dead lab-definition and time-adjustment
// endpoints (OD-07), kept untouched.
// Phase 3: handlers moved verbatim from the former server.js (golden-master verified).

function registerLabRoutes(app, { pool, requireAuth }) {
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
}

module.exports = { registerLabRoutes };
