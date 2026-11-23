'use strict';
// History and student search (FR-HI-01..04, TD-20). Teacher only. HTTP mapping only.
const { AppError, toAppError } = require('../http/app-error');
const v = require('../validation/validators');

const MAX_USN_LENGTH = 32;

function registerHistoryRoutes(app, { labSessionService, attendanceService, studentRepo, participationRepo, requireAuth }) {
  /**
   * GET /api/labs?page=1&size=20[&lab_id=] -> [{ lab_session_id, lab_id, lab_name, subject_code, subject_name, duration_minutes,
   *   start_time, end_time, state, created_by, created_by_name, participants, attendance counts }]
   */
  app.get('/api/labs', requireAuth, async (req, res, next) => {
    try {
      const size = v.isAbsent(req.query.size) ? 20 : v.positiveInteger(req.query.size, 'size', { max: 100 });
      const page = v.isAbsent(req.query.page) ? 1 : v.positiveInteger(req.query.page, 'page', { max: 100000 });
      const labId = v.isAbsent(req.query.lab_id) ? null : v.positiveInteger(req.query.lab_id, 'lab_id');
      res.json(await labSessionService.listOccurrences({ limit: size, offset: (page - 1) * size, labId }));
    } catch (error) {
      next(toAppError(error, 'Failed to list lab sessions'));
    }
  });

  /**
   * GET /api/lab-sessions/live -> running and upcoming sessions in all laboratories (Phase 9A)
   *   [{ lab_session_id, lab_id, lab_name, subject_id, subject_code, subject_name, created_by, teacher_name,
   *      start_time, end_time, running }]
   */
  app.get('/api/lab-sessions/live', requireAuth, async (req, res, next) => {
    try {
      res.json(await labSessionService.listLive());
    } catch (error) {
      next(toAppError(error, 'Failed to list live lab sessions'));
    }
  });

  /**
   * GET /api/labs/:id -> { session, attendance: { final, policy_id, records }, participants: [connections] }
   */
  app.get('/api/labs/:id', requireAuth, async (req, res, next) => {
    try {
      const id = v.positiveInteger(req.params.id, 'lab session id');
      const session = await labSessionService.getById(id);
      if (!session) return next(new AppError(404, 'NOT_FOUND', 'Lab session not found'));
      const [attendance, participants] = await Promise.all([
        attendanceService.getAttendance(id),
        participationRepo.findBySession(id),
      ]);
      res.json({ session, attendance, participants });
    } catch (error) {
      next(toAppError(error, 'Failed to fetch lab session'));
    }
  });

  /**
   * GET /api/students?q=<text> -> [{ usn, name, login_id }] (USN, name or login ID contains q; max 50)
   */
  app.get('/api/students', requireAuth, async (req, res, next) => {
    try {
      const q = v.isAbsent(req.query.q) ? '' : v.string(req.query.q, 'q', { maxLength: 64 });
      res.json(await studentRepo.search(q));
    } catch (error) {
      next(toAppError(error, 'Failed to search students'));
    }
  });

  /**
   * GET /api/students/:usn/history -> [{ lab_session_id, start_time, end_time, participation_id, status, ... }]
   */
  app.get('/api/students/:usn/history', requireAuth, async (req, res, next) => {
    try {
      const usn = v.string(req.params.usn, 'usn', { maxLength: MAX_USN_LENGTH });
      const student = await studentRepo.findByUsn(usn);
      if (!student) return next(new AppError(404, 'NOT_FOUND', 'Student not found'));
      res.json(await attendanceService.getStudentHistory(usn));
    } catch (error) {
      next(toAppError(error, 'Failed to fetch student history'));
    }
  });
}

module.exports = { registerHistoryRoutes };
