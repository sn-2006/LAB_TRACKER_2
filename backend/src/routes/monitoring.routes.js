'use strict';
// Teacher monitoring routes (design: MonitoringRoutes). HTTP mapping only; logic in MonitoringQueryService.
const { AppError, toAppError } = require('../http/app-error');

function registerMonitoringRoutes(app, { monitoringQueryService, requireAuth }) {
  /**
   * GET /api/active-sessions
   * List active lab sessions and connected students with real-time logs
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
   * GET /api/students/:usn/connections
   * List connection history for a student
   */
  app.get('/api/students/:usn/connections', requireAuth, async (req, res, next) => {
    const { usn } = req.params;
    if (!usn) return next(new AppError(400, 'VALIDATION', 'usn required'));
    try {
      const connections = await monitoringQueryService.getStudentConnectionHistory(usn);
      res.json(connections);
    } catch (error) {
      next(toAppError(error, 'Database query failed'));
    }
  });

  /**
   * GET /api/students/:usn/history
   * List student history (connections and participations)
   */
  app.get('/api/students/:usn/history', requireAuth, async (req, res, next) => {
    const { usn } = req.params;
    if (!usn) return next(new AppError(400, 'VALIDATION', 'usn required'));
    try {
      const connections = await monitoringQueryService.getStudentConnectionHistory(usn);
      res.json(connections);
    } catch (error) {
      next(toAppError(error, 'Database query failed'));
    }
  });

  /**
   * GET /api/participations/:id/connections
   * List all connections belonging to a participation
   */
  app.get('/api/participations/:id/connections', requireAuth, async (req, res, next) => {
    const id = parseInt(req.params.id, 10);
    if (!id || id <= 0) return next(new AppError(400, 'VALIDATION', 'invalid participation id'));
    try {
      const connections = await monitoringQueryService.getParticipationConnections(id);
      res.json(connections);
    } catch (error) {
      next(toAppError(error, 'Database query failed'));
    }
  });
}

module.exports = { registerMonitoringRoutes };
