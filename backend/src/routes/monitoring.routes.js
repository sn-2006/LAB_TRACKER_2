'use strict';
// Teacher monitoring routes (design: MonitoringRoutes). HTTP mapping only; logic in MonitoringQueryService.
const { AppError, toAppError } = require('../http/app-error');
const v = require('../validation/validators');

const MAX_USN_LENGTH = 32;

function registerMonitoringRoutes(app, { monitoringQueryService, requireAuth, now = () => new Date() }) {
  /**
   * GET /api/active-sessions
   * List active lab sessions and connected students with real-time logs.
   * Contract frozen by the approved golden master (legacy flat-file sessions); the agent-based view with
   * connection state is GET /api/active-participants.
   */
  app.get('/api/active-sessions', requireAuth, async (req, res, next) => {
    try {
      const sessions = await monitoringQueryService.listActiveSessionsWithLogs();
      res.json(sessions);
    } catch (error) {
      next(new AppError(500, 'INTERNAL_ERROR', 'Database query failed', { cause: error }));
    }
  });

  /**
   * GET /api/active-participants
   * Students currently connected through the agent API, one row per student, with
   * connection_state ACTIVE | STALE derived from last_seen_at (FR-TM-01/02, stm-connection).
   */
  app.get('/api/active-participants', requireAuth, async (req, res, next) => {
    try {
      res.json(await monitoringQueryService.listActiveParticipants(now()));
    } catch (error) {
      next(toAppError(error, 'Database query failed'));
    }
  });

  /**
   * GET /api/students/:usn/connections
   * List connection history for a student (newest first)
   */
  app.get('/api/students/:usn/connections', requireAuth, async (req, res, next) => {
    try {
      const usn = v.string(req.params.usn, 'usn', { maxLength: MAX_USN_LENGTH });
      res.json(await monitoringQueryService.getStudentConnectionHistory(usn));
    } catch (error) {
      next(toAppError(error, 'Database query failed'));
    }
  });

  /**
   * GET /api/participations/:id/events?after=<cursor>&limit=<1..200>   (FR-TM-03..06, NFR-PERF-05)
   * 200 { events: [TimelineEntry], next_cursor } in receive order; poll again with after=next_cursor.
   */
  app.get('/api/participations/:id/events', requireAuth, async (req, res, next) => {
    try {
      const id = v.positiveInteger(req.params.id, 'participation id');
      const limit = v.isAbsent(req.query.limit) ? undefined : v.positiveInteger(req.query.limit, 'limit', { max: 200 });
      const after = typeof req.query.after === 'string' ? req.query.after : undefined;
      const timeline = await monitoringQueryService.getTimeline(id, { after, limit });
      if (!timeline) return next(new AppError(404, 'NOT_FOUND', 'Participation not found'));
      res.json(timeline);
    } catch (error) {
      next(toAppError(error, 'Database query failed'));
    }
  });

  /**
   * GET /api/participations/:id/connections
   * List all connections belonging to a participation (oldest first)
   */
  app.get('/api/participations/:id/connections', requireAuth, async (req, res, next) => {
    try {
      const id = v.positiveInteger(req.params.id, 'participation id');
      res.json(await monitoringQueryService.getParticipationConnections(id));
    } catch (error) {
      next(toAppError(error, 'Database query failed'));
    }
  });
}

module.exports = { registerMonitoringRoutes };
