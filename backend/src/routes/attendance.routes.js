'use strict';
// Attendance routes (design: part of LabRoutes/AttendanceService).
// Phase 3: handlers moved verbatim from the former server.js (golden-master verified).

function registerAttendanceRoutes(app, { pool, requireAuth }) {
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
}

module.exports = { registerAttendanceRoutes };
