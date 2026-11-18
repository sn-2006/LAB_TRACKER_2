'use strict';
// Lab occurrence routes (design: LabRoutes). HTTP mapping only; logic in LabSessionService.
// Also hosts the dead lab-definition and time-adjustment endpoints (OD-07), kept untouched; they call
// their repositories directly (documented exception: no business logic, never read elsewhere).

function registerLabRoutes(app, { labSessionService, labDefinitionRepo, timeAdjustmentRepo, requireAuth }) {
  /**
   * POST /api/lab/start
   * Ensure a lab session is marked active
   */
  app.post('/api/lab/start', requireAuth, async (req, res) => {
    const { lab_id } = req.body;
    if (!lab_id) return res.status(400).json({ error: 'lab_id required' });
    try {
      const lab = await labDefinitionRepo.markActive(lab_id);
      res.json({ message: 'Lab started', lab });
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
      const lab = await labDefinitionRepo.markInactive(lab_id);
      res.json({ message: 'Lab stopped', lab });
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
      const adjustment = await timeAdjustmentRepo.insert({ usn, lab_id, new_start_time, new_end_time, reason });
      res.json({ message: 'Time adjustment applied', adjustment });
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
      const { session, status } = await labSessionService.startOrSchedule({ duration, scheduledStart: scheduled_start });
      res.json({ message: status === 'active' ? 'Lab session started' : 'Lab session scheduled', session, status });
    } catch (error) {
      // KNOWN DEFECT (S7): internal error message returned to the client; Phase 4.
      res.status(500).json({ error: 'Failed to schedule lab session', details: error.message });
    }
  });

  /**
   * POST /api/end-lab
   * Terminate current or upcoming session (early cancellation)
   */
  app.post('/api/end-lab', requireAuth, async (req, res) => {
    try {
      const session = await labSessionService.endCurrent();
      res.json({ message: 'Lab session ended', session });
    } catch (error) {
      res.status(500).json({ error: 'Failed to end lab session' });
    }
  });

  /**
   * GET /api/current-lab
   * Time-driven: returns session if NOW() is within [start_time, end_time].
   * Sessions auto-activate and auto-expire based on schedule; no manual flag needed.
   */
  app.get('/api/current-lab', async (req, res) => {
    try {
      res.json(await labSessionService.getCurrent());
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
      res.json(await labSessionService.getNext());
    } catch (error) {
      res.status(500).json({ error: 'Failed to fetch next lab session' });
    }
  });
}

module.exports = { registerLabRoutes };
