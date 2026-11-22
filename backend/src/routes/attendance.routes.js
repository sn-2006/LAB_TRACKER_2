'use strict';
// Attendance routes (FR-AT-04/06). HTTP mapping only; logic in AttendanceService.
const { AppError, toAppError } = require('../http/app-error');
const v = require('../validation/validators');

function registerAttendanceRoutes(app, { attendanceService, requireAuth }) {
  /**
   * GET /api/attendance
   * Attendance of the latest started lab session (dashboard contract: [{ usn, name, ... }]).
   * Phase 8: every roster student with status present | late | partial | absent, connected_seconds,
   * first_joined_at, last_seen_at, connection_count, lab_session_id and final. Labs created before
   * Phase 8 keep the legacy "present at the end" list.
   */
  app.get('/api/attendance', requireAuth, async (req, res, next) => {
    try {
      res.json(await attendanceService.getLatestAttendance());
    } catch (error) {
      next(new AppError(500, 'INTERNAL_ERROR', 'Failed to fetch attendance', { cause: error }));
    }
  });

  /**
   * GET /api/labs/:id/attendance -> { final, policy_id, records }  (provisional while the lab runs)
   */
  app.get('/api/labs/:id/attendance', requireAuth, async (req, res, next) => {
    try {
      const result = await attendanceService.getAttendance(v.positiveInteger(req.params.id, 'lab session id'));
      if (!result) return next(new AppError(404, 'NOT_FOUND', 'Lab session not found'));
      res.json(result);
    } catch (error) {
      next(toAppError(error, 'Failed to fetch attendance'));
    }
  });
}

module.exports = { registerAttendanceRoutes };
