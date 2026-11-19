'use strict';
// Attendance routes. HTTP mapping only; logic in AttendanceService.
const { AppError } = require('../http/app-error');

function registerAttendanceRoutes(app, { attendanceService, requireAuth }) {
  /**
   * GET /api/attendance
   * List of students present till end of session
   */
  app.get('/api/attendance', requireAuth, async (req, res, next) => {
    try {
      res.json(await attendanceService.getLegacyAttendance());
    } catch (error) {
      // P4-2 (S7 fixed): internal error text is logged, not returned.
      next(new AppError(500, 'INTERNAL_ERROR', 'Failed to fetch attendance', { cause: error }));
    }
  });
}

module.exports = { registerAttendanceRoutes };
