'use strict';
// Lab occurrence routes (design: LabRoutes). HTTP mapping only; logic in LabSessionService.
// Also hosts the dead lab-definition and time-adjustment endpoints (OD-07), kept untouched; they call
// their repositories directly (documented exception: no business logic, never read elsewhere).
// P4-2: errors go through the central error handler (codes added, no internal text to clients).
// P4-3: input types are validated (SEC-10). Business rules (duration limit, overlap, start in the
//       past: audit B2-B4) remain Phase 6.
const { AppError, toAppError } = require('../http/app-error');
const v = require('../validation/validators');

// Type/sanity bound only; the business limit MAX_LAB_MINUTES (FR-LM-03, default 480) is enforced by
// LabSessionService with code INVALID_DURATION.
const MAX_DURATION_MINUTES = 100000;

// P4-8 (SEC-13): lab start and end are logged with the acting teacher's ID.
function registerLabRoutes(app, { labSessionService, labDefinitionRepo, timeAdjustmentRepo, requireAuth, logger }) {
  /**
   * POST /api/lab/start
   * Ensure a lab session is marked active
   */
  app.post('/api/lab/start', requireAuth, async (req, res, next) => {
    const { lab_id } = req.body;
    if (!lab_id) return next(new AppError(400, 'VALIDATION', 'lab_id required'));
    try {
      const lab = await labDefinitionRepo.markActive(v.positiveInteger(lab_id, 'lab_id'));
      res.json({ message: 'Lab started', lab });
    } catch (error) {
      next(toAppError(error, 'Database update failed'));
    }
  });

  /**
   * POST /api/lab/stop
   * Terminate active lab session
   */
  app.post('/api/lab/stop', requireAuth, async (req, res, next) => {
    const { lab_id } = req.body;
    if (!lab_id) return next(new AppError(400, 'VALIDATION', 'lab_id required'));
    try {
      const lab = await labDefinitionRepo.markInactive(v.positiveInteger(lab_id, 'lab_id'));
      res.json({ message: 'Lab stopped', lab });
    } catch (error) {
      next(toAppError(error, 'Database update failed'));
    }
  });

  /**
   * POST /api/time-adjustment
   * Add a time adjustment overriding regular constraints
   */
  app.post('/api/time-adjustment', requireAuth, async (req, res, next) => {
    const { usn, lab_id, new_start_time, new_end_time, reason } = req.body;
    if (!usn || !lab_id) return next(new AppError(400, 'VALIDATION', 'Missing required parameters'));

    try {
      v.string(usn, 'usn', { maxLength: 32 });
      v.positiveInteger(lab_id, 'lab_id');
      v.optionalIsoDateTime(new_start_time, 'new_start_time');
      v.optionalIsoDateTime(new_end_time, 'new_end_time');
      v.optionalString(reason, 'reason', { maxLength: 1000 });
      const adjustment = await timeAdjustmentRepo.insert({ usn, lab_id, new_start_time, new_end_time, reason });
      res.json({ message: 'Time adjustment applied', adjustment });
    } catch (error) {
      next(toAppError(error, 'Database insert failed'));
    }
  });

  /**
   * POST /api/start-lab
   * Schedule or immediately start a lab session.
   * Body: { duration: number (minutes), lab_id, subject_id, scheduled_start?: ISO datetime string }
   * Phase 9A: lab_id (laboratory in service) and subject_id (active subject) are required.
   * If scheduled_start is omitted, session starts immediately (NOW()).
   */
  app.post('/api/start-lab', requireAuth, async (req, res, next) => {
    const { duration, scheduled_start, lab_id, subject_id } = req.body;
    if (!duration) return next(new AppError(400, 'VALIDATION', 'duration (in minutes) required'));
    if (v.isAbsent(lab_id) || v.isAbsent(subject_id)) return next(new AppError(400, 'VALIDATION', 'lab_id and subject_id are required'));
    try {
      const minutes = v.positiveInteger(duration, 'duration', { max: MAX_DURATION_MINUTES });
      const scheduledStart = v.optionalIsoDateTime(scheduled_start, 'scheduled_start');
      const labId = v.positiveInteger(lab_id, 'lab_id');
      const subjectId = v.positiveInteger(subject_id, 'subject_id');
      const { session, status } = await labSessionService.startOrSchedule({ duration: minutes, scheduledStart, teacherId: req.user.teacher_id, labId, subjectId });
      logger.info('lab.start', {
        teacher_id: req.user.teacher_id, lab_session_id: session ? session.lab_session_id : null, lab_id: labId, subject_id: subjectId, status, correlation_id: req.correlationId,
      });
      res.json({ message: status === 'active' ? 'Lab session started' : 'Lab session scheduled', session, status });
    } catch (error) {
      next(toAppError(error, 'Failed to schedule lab session'));
    }
  });

  /**
   * POST /api/end-lab
   * Ends the running occurrence early, or cancels a scheduled one (FR-LM-06/07).
   * Body (optional): { lab_session_id } - default: the teacher's own running occurrence, else their next scheduled one.
   * 200 { message, session } (session null when there was nothing to end); 404 NO_SESSION; 409 INVALID_STATE.
   */
  app.post('/api/end-lab', requireAuth, async (req, res, next) => {
    try {
      const raw = req.body ? req.body.lab_session_id : undefined;
      const labSessionId = v.isAbsent(raw) ? null : v.positiveInteger(raw, 'lab_session_id');
      const { session, action } = await labSessionService.endOrCancel({ labSessionId, teacherId: req.user.teacher_id });
      logger.info(action === 'cancelled' ? 'lab.cancel' : 'lab.end', {
        teacher_id: req.user.teacher_id, lab_session_id: session ? session.lab_session_id : null, correlation_id: req.correlationId,
      });
      res.json({ message: action === 'cancelled' ? 'Lab session cancelled' : 'Lab session ended', session });
    } catch (error) {
      next(toAppError(error, 'Failed to end lab session'));
    }
  });

  /**
   * GET /api/current-lab
   * Time-driven: returns session if NOW() is within [start_time, end_time].
   * Sessions auto-activate and auto-expire based on schedule; no manual flag needed.
   */
  app.get('/api/current-lab', async (req, res, next) => {
    try {
      res.json(await labSessionService.getCurrent());
    } catch (error) {
      next(toAppError(error, 'Failed to fetch current lab session'));
    }
  });

  /**
   * GET /api/next-lab
   * Returns the nearest upcoming scheduled session (start_time in the future).
   * Used by UI to show a countdown before session begins.
   */
  app.get('/api/next-lab', requireAuth, async (req, res, next) => {
    try {
      res.json(await labSessionService.getNext());
    } catch (error) {
      next(toAppError(error, 'Failed to fetch next lab session'));
    }
  });
}

module.exports = { registerLabRoutes, MAX_DURATION_MINUTES };
