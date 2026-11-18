'use strict';
// Express application factory (composition root).
// Middleware and routes are registered in exactly the same order as the former server.js.
const express = require('express');
const cors = require('cors');
const { createRequireAuth } = require('./middleware/require-auth');
const { registerAuthRoutes } = require('./routes/auth.routes');
const { registerHealthRoutes } = require('./routes/health.routes');
const { registerMonitoringRoutes } = require('./routes/monitoring.routes');
const { registerLabRoutes } = require('./routes/lab.routes');
const { registerAttendanceRoutes } = require('./routes/attendance.routes');
const { registerLegacyStudentRoutes } = require('./routes/legacy-student.routes');

function createApp({ pool, config }) {
  const app = express();

  app.use(cors());
  app.use(express.json());

  const requireAuth = createRequireAuth(config.jwtSecret);
  const { sessionsDir } = config;

  registerAuthRoutes(app, { pool, jwtSecret: config.jwtSecret, requireAuth });
  registerHealthRoutes(app, { pool });
  registerMonitoringRoutes(app, { pool, requireAuth, sessionsDir });
  registerLabRoutes(app, { pool, requireAuth });
  registerAttendanceRoutes(app, { pool, requireAuth });
  registerLegacyStudentRoutes(app, { pool, sessionsDir });

  return app;
}

module.exports = { createApp };
