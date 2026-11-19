'use strict';
// Teacher monitoring routes (design: MonitoringRoutes). HTTP mapping only; logic in MonitoringQueryService.
const { AppError } = require('../http/app-error');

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
}

module.exports = { registerMonitoringRoutes };
