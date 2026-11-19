'use strict';
// Lab occurrence routes (design: LabRoutes). HTTP mapping only; logic in LabSessionService.
// Also hosts the dead lab-definition and time-adjustment endpoints (OD-07), kept untouched; they call
// their repositories directly (documented exception: no business logic, never read elsewhere).
// P4-2: errors go through the central error handler (codes added, no internal text to clients).
const { AppError } = require('../http/app-error');

function registerLabRoutes(app, { labSessionService, labDefinitionRepo, timeAdjustmentRepo, requireAuth }) {
  /**
   * POST /api/lab/start
   * Ensure a lab session is marked active
   */
  app.post('/api/lab/start', requireAuth, async (req, res, next) => {
    const { lab_id } = req.body;
    if (!lab_id) return next(new AppError(400, 'VALIDATION', 'lab_id required'));
    try {
      const lab = await labDefinitionRepo.markActive(lab_id);
      res.json({ message: 'Lab started', lab });
    } catch (error) {
      next(new AppError(500, 'INTERNAL_ERROR', 'Database update failed', { cause: error }));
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
      const lab = await labDefinitionRepo.markInactive(lab_id);
      res.json({ message: 'Lab stopped', lab });
    } catch (error) {
      next(new AppError(500, 'INTERNAL_ERROR', 'Database update failed', { cause: error }));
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
      const adjustment = await timeAdjustmentRepo.insert({ usn, lab_id, new_start_time, new_end_time, reason });
      res.json({ message: 'Time adjustment applied', adjustment });
    } catch (error) {
      next(new AppError(500, 'INTERNAL_ERROR', 'Database insert failed', { cause: error }));
    }
  });

  /**
   * POST /api/start-lab
   * Schedule or immediately start a lab session.
   * Body: { duration: number (minutes), scheduled_start?: ISO datetime string }
   * If scheduled_start is omitted, session starts immediately (NOW()).
   */
  app.post('/api/start-lab', requireAuth, async (req, res, next) => {
    const { duration, scheduled_start } = req.body;
    if (!duration) return next(new AppError(400, 'VALIDATION', 'duration (in minutes) required'));
    try {
      const { session, status } = await labSessionService.startOrSchedule({ duration, scheduledStart: scheduled_start });
      res.json({ message: status === 'active' ? 'Lab session started' : 'Lab session scheduled', session, status });
    } catch (error) {
      // P4-2 (S7 fixed): internal error text is logged, not returned. Input validation: P4-3.
      next(new AppError(500, 'INTERNAL_ERROR', 'Failed to schedule lab session', { cause: error }));
    }
  });

  /**
   * POST /api/end-lab
   * Terminate current or upcoming session (early cancellation)
   */
  app.post('/api/end-lab', requireAuth, async (req, res, next) => {
    try {
      const session = await labSessionService.endCurrent();
      res.json({ message: 'Lab session ended', session });
    } catch (error) {
      next(new AppError(500, 'INTERNAL_ERROR', 'Failed to end lab session', { cause: error }));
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
      next(new AppError(500, 'INTERNAL_ERROR', 'Failed to fetch current lab session', { cause: error }));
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
      next(new AppError(500, 'INTERNAL_ERROR', 'Failed to fetch next lab session', { cause: error }));
    }
  });
}

module.exports = { registerLabRoutes };
