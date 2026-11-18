'use strict';
// Attendance routes. HTTP mapping only; logic in AttendanceService.

function registerAttendanceRoutes(app, { attendanceService, requireAuth }) {
  /**
   * GET /api/attendance
   * List of students present till end of session
   */
  app.get('/api/attendance', requireAuth, async (req, res) => {
    try {
      res.json(await attendanceService.getLegacyAttendance());
    } catch (error) {
      // KNOWN DEFECT (S7): internal error message returned to the client; Phase 4.
      res.status(500).json({ error: 'Failed to fetch attendance', details: error.message });
    }
  });
}

module.exports = { registerAttendanceRoutes };
