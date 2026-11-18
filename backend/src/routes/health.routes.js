'use strict';
// Health check route. Calls HealthRepository directly (documented exception: no business logic).
// KNOWN DEFECT (S7): internal error message returned to the client; Phase 4.

function registerHealthRoutes(app, { healthRepo }) {
  // Helper to check DB connection
  app.get('/api/health', async (req, res) => {
    try {
      const dbTime = await healthRepo.now();
      res.json({ status: 'ok', db_time: dbTime });
    } catch (error) {
      res.status(500).json({ status: 'error', message: error.message });
    }
  });
}

module.exports = { registerHealthRoutes };
