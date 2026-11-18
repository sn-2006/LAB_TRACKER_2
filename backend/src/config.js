'use strict';
// Configuration loading and validation (design class: Config).
// Phase 3: behaviour identical to the former inline code in server.js:
//   - dotenv reads <current working directory>/.env (unchanged; start the backend from backend/)
//   - PORT falls back to 3001
//   - JWT_SECRET is mandatory (>= 32 chars); the value is never printed
const path = require('path');

const MIN_JWT_SECRET_LENGTH = 32;

// backend/ directory and the legacy flat-file log directory (<repo>/sessions), exactly as the
// former `path.join(__dirname, '../sessions')` in backend/server.js.
const BACKEND_DIR = path.join(__dirname, '..');
const SESSIONS_DIR = path.join(BACKEND_DIR, '../sessions');

function loadConfig() {
  require('dotenv').config();

  const jwtSecret = process.env.JWT_SECRET;
  if (!jwtSecret || jwtSecret.length < MIN_JWT_SECRET_LENGTH) {
    // Never print the value itself.
    console.error(`FATAL: JWT_SECRET is missing or shorter than ${MIN_JWT_SECRET_LENGTH} characters. ` +
      'Set it in backend/.env (see README "Run Backend"). Refusing to start.');
    process.exit(1);
  }

  return Object.freeze({
    port: process.env.PORT || 3001,
    jwtSecret,
    sessionsDir: SESSIONS_DIR,
  });
}

module.exports = { loadConfig, MIN_JWT_SECRET_LENGTH, SESSIONS_DIR };
