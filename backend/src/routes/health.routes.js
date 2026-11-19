'use strict';
// Health check route. Calls HealthRepository directly (documented exception: no business logic).
// P4-2 (FR-AD-04, SEC-09): a database failure returns 503 DB_UNAVAILABLE without internal text.
const { AppError } = require('../http/app-error');

function registerHealthRoutes(app, { healthRepo }) {
  // Helper to check DB connection
  app.get('/api/health', async (req, res, next) => {
    try {
      const dbTime = await healthRepo.now();
      res.json({ status: 'ok', db_time: dbTime });
    } catch (error) {
      next(new AppError(503, 'DB_UNAVAILABLE', 'Database unavailable', { cause: error, extraBody: { status: 'error' } }));
    }
  });
}

module.exports = { registerHealthRoutes };
