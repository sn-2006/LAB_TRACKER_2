'use strict';
// Express application factory (composition root).
// Middleware and routes are registered in exactly the same order as the former server.js.
const express = require('express');
const cors = require('cors');
const { registerLegacyAllRoutes } = require('./routes/legacy-all.routes');

function createApp({ pool, config }) {
  const app = express();

  app.use(cors());
  app.use(express.json());

  registerLegacyAllRoutes(app, { pool, jwtSecret: config.jwtSecret, sessionsDir: config.sessionsDir });

  return app;
}

module.exports = { createApp };
