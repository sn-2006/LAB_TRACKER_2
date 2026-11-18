'use strict';
// Health check route.
// Phase 3: handlers moved verbatim from the former server.js (golden-master verified).

function registerHealthRoutes(app, { pool }) {
  // Helper to check DB connection
  app.get('/api/health', async (req, res) => {
    try {
      const time = await pool.query('SELECT NOW()');
      res.json({ status: 'ok', db_time: time.rows[0].now });
    } catch (error) {
      res.status(500).json({ status: 'error', message: error.message });
    }
  });
}

module.exports = { registerHealthRoutes };
