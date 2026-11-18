'use strict';
// Teacher monitoring routes (design: MonitoringRoutes). HTTP mapping only; logic in MonitoringQueryService.

function registerMonitoringRoutes(app, { monitoringQueryService, requireAuth }) {
  /**
   * GET /api/active-sessions
   * List active lab sessions and connected students with real-time logs
   */
  app.get('/api/active-sessions', requireAuth, async (req, res) => {
    try {
      const sessions = await monitoringQueryService.listActiveSessionsWithLogs();
      res.json(sessions);
    } catch (error) {
      res.status(500).json({ error: 'Database query failed' });
    }
  });
}

module.exports = { registerMonitoringRoutes };
