'use strict';
// Configuration loading and validation (design class: Config).
//   - dotenv reads <current working directory>/.env (unchanged; start the backend from backend/)
//   - every setting is validated at startup; an invalid or missing mandatory setting stops the
//     process with exit code 1 (FR-AD-05). Error messages name the setting, never its value.
// Phase 4 adds HOST, CORS_ORIGINS (used in app.js), LEGACY_STUDENT_API (legacy routes), ACCESS_LOG
// (request-context), TEACHER_TOKEN_TTL (TokenService), BCRYPT_COST (password hasher), the login
// rate-limit values (LoginRateLimiter) and honours PGDATABASE (TD-38). All are documented in .env.example.
const path = require('path');

const MIN_JWT_SECRET_LENGTH = 32;
const MIN_BCRYPT_COST = 10;
const MAX_BCRYPT_COST = 15;
const MAX_TOKEN_TTL_SECONDS = 7 * 24 * 3600;
const LOOPBACK_HOSTS = new Set(['127.0.0.1', '::1', 'localhost']);

const DEFAULTS = Object.freeze({
  PORT: 3001,
  HOST: '0.0.0.0',
  CORS_ORIGINS: 'http://localhost:5173',
  LEGACY_STUDENT_API: false,
  ACCESS_LOG: true,
  TEACHER_TOKEN_TTL: '12h',
  BCRYPT_COST: 10,
  LOGIN_RATE_LIMIT_PER_ID: 5,
  LOGIN_RATE_LIMIT_PER_IP: 100,
  LOGIN_RATE_LIMIT_WINDOW_SECONDS: 300,
  PGDATABASE: 'lab_tracker',
  RECONNECT_GRACE_SECONDS: 300,
  HEARTBEAT_STALE_SECONDS: 30,
  LAB_ENDING_WARNING_SECONDS: 120,
  EXPIRY_INTERVAL_SECONDS: 30,
  EVENT_BATCH_MAX_COUNT: 100,
  EVENT_BATCH_MAX_BYTES: 524288,
  EVENT_WINDOW_TOLERANCE_SECONDS: 60,
  MAX_LAB_MINUTES: 480,
  SCHEDULE_PAST_TOLERANCE_SECONDS: 60,
  ATTENDANCE_PRESENT_PERCENT: 75,
  ATTENDANCE_PARTIAL_PERCENT: 25,
  ATTENDANCE_LATE_MINUTES: 10,
  ATTENDANCE_COUNT_STALE: false,
});

// backend/ directory and the legacy flat-file log directory (<repo>/sessions), exactly as the
// former `path.join(__dirname, '../sessions')` in backend/server.js.
const BACKEND_DIR = path.join(__dirname, '..');
const SESSIONS_DIR = path.join(BACKEND_DIR, '../sessions');

class ConfigError extends Error {
  constructor(problems) {
    super(`Invalid configuration: ${problems.join('; ')}`);
    this.name = 'ConfigError';
    this.problems = problems;
  }
}

// --- small parsers: each returns the parsed value or pushes a problem (never echoing the value) ---

function isSet(env, name) {
  return env[name] !== undefined && String(env[name]).trim() !== '';
}

function parseIntSetting(env, name, { min, max }, problems) {
  if (!isSet(env, name)) return DEFAULTS[name];
  const raw = String(env[name]).trim();
  if (!/^\d+$/.test(raw)) {
    problems.push(`${name} must be a whole number between ${min} and ${max}`);
    return undefined;
  }
  const n = Number(raw);
  if (n < min || n > max) {
    problems.push(`${name} must be between ${min} and ${max}`);
    return undefined;
  }
  return n;
}

function parseBoolSetting(env, name, problems) {
  if (!isSet(env, name)) return DEFAULTS[name];
  const raw = String(env[name]).trim().toLowerCase();
  if (raw === 'true') return true;
  if (raw === 'false') return false;
  problems.push(`${name} must be "true" or "false"`);
  return undefined;
}

// Accepts jsonwebtoken-style durations restricted to <n>[s|m|h|d] or plain seconds.
function parseDurationSeconds(env, name, problems) {
  const raw = isSet(env, name) ? String(env[name]).trim() : DEFAULTS[name];
  const m = /^([1-9]\d*)([smhd]?)$/.exec(raw);
  if (!m) {
    problems.push(`${name} must look like 30m, 12h, 1d or a number of seconds`);
    return undefined;
  }
  const factor = { '': 1, s: 1, m: 60, h: 3600, d: 86400 }[m[2]];
  const seconds = Number(m[1]) * factor;
  if (seconds > MAX_TOKEN_TTL_SECONDS) {
    problems.push(`${name} must not exceed 7 days`);
    return undefined;
  }
  return seconds;
}

// Comma-separated list of exact browser origins (scheme://host[:port]); "*" is not allowed (SEC-07).
function parseOrigins(env, name, problems) {
  const raw = isSet(env, name) ? String(env[name]) : DEFAULTS[name];
  const items = raw.split(',').map(s => s.trim()).filter(Boolean);
  if (items.length === 0) {
    problems.push(`${name} must list at least one origin`);
    return undefined;
  }
  const origins = [];
  for (const item of items) {
    let url;
    try { url = new URL(item); } catch { url = null; }
    const ok = url && (url.protocol === 'http:' || url.protocol === 'https:') &&
      url.origin === item.replace(/\/$/, '');
    if (!ok) {
      problems.push(`${name} entries must be exact origins such as http://localhost:5173 (no "*", path or query)`);
      return undefined;
    }
    origins.push(url.origin);
  }
  return Object.freeze([...new Set(origins)]);
}

// Pure: validates an environment object and returns the frozen configuration, or throws ConfigError.
function parseConfig(env) {
  const problems = [];

  const jwtSecret = env.JWT_SECRET;
  if (!jwtSecret || jwtSecret.length < MIN_JWT_SECRET_LENGTH) {
    problems.push(`JWT_SECRET is missing or shorter than ${MIN_JWT_SECRET_LENGTH} characters`);
  }

  const port = parseIntSetting(env, 'PORT', { min: 1, max: 65535 }, problems);
  const host = isSet(env, 'HOST') ? String(env.HOST).trim() : DEFAULTS.HOST;
  const corsOrigins = parseOrigins(env, 'CORS_ORIGINS', problems);
  const legacyStudentApi = parseBoolSetting(env, 'LEGACY_STUDENT_API', problems);
  const accessLog = parseBoolSetting(env, 'ACCESS_LOG', problems);
  const teacherTokenTtlSeconds = parseDurationSeconds(env, 'TEACHER_TOKEN_TTL', problems);
  const bcryptCost = parseIntSetting(env, 'BCRYPT_COST', { min: MIN_BCRYPT_COST, max: MAX_BCRYPT_COST }, problems);
  const perLoginId = parseIntSetting(env, 'LOGIN_RATE_LIMIT_PER_ID', { min: 1, max: 1000 }, problems);
  const perIp = parseIntSetting(env, 'LOGIN_RATE_LIMIT_PER_IP', { min: 1, max: 100000 }, problems);
  const windowSeconds = parseIntSetting(env, 'LOGIN_RATE_LIMIT_WINDOW_SECONDS', { min: 1, max: 86400 }, problems);
  const reconnectGraceSeconds = parseIntSetting(env, 'RECONNECT_GRACE_SECONDS', { min: 10, max: 3600 }, problems);
  const heartbeatStaleSeconds = parseIntSetting(env, 'HEARTBEAT_STALE_SECONDS', { min: 5, max: 300 }, problems);
  const labEndingWarningSeconds = parseIntSetting(env, 'LAB_ENDING_WARNING_SECONDS', { min: 10, max: 600 }, problems);
  // 0 disables the expiry timer (tests); otherwise at most 30 s as designed (seq-06 "tick <= 30 s").
  // Phase 7 event ingestion (FR-ED-06/09; SRS defaults 100 events / 512 KB / 60 s).
  const eventBatchMaxCount = parseIntSetting(env, 'EVENT_BATCH_MAX_COUNT', { min: 1, max: 1000 }, problems);
  const eventBatchMaxBytes = parseIntSetting(env, 'EVENT_BATCH_MAX_BYTES', { min: 16384, max: 5242880 }, problems);
  const eventWindowToleranceSeconds = parseIntSetting(env, 'EVENT_WINDOW_TOLERANCE_SECONDS', { min: 0, max: 3600 }, problems);
  // Phase 8: lab lifecycle (FR-LM-03) and attendance policy (FR-AT-02/07; OD-01, OD-03 defaults).
  const maxLabMinutes = parseIntSetting(env, 'MAX_LAB_MINUTES', { min: 1, max: 1440 }, problems);
  const schedulePastToleranceSeconds = parseIntSetting(env, 'SCHEDULE_PAST_TOLERANCE_SECONDS', { min: 0, max: 3600 }, problems);
  const attendancePresentPercent = parseIntSetting(env, 'ATTENDANCE_PRESENT_PERCENT', { min: 0, max: 100 }, problems);
  // Phase 9B: partial threshold (present >= PRESENT, partial >= PARTIAL, absent below).
  const attendancePartialPercent = parseIntSetting(env, 'ATTENDANCE_PARTIAL_PERCENT', { min: 0, max: 100 }, problems);
  if (attendancePartialPercent > attendancePresentPercent) problems.push('ATTENDANCE_PARTIAL_PERCENT must not exceed ATTENDANCE_PRESENT_PERCENT');
  const attendanceLateMinutes = parseIntSetting(env, 'ATTENDANCE_LATE_MINUTES', { min: 0, max: 600 }, problems);
  const attendanceCountStale = parseBoolSetting(env, 'ATTENDANCE_COUNT_STALE', problems);
  const expiryIntervalSeconds = parseIntSetting(env, 'EXPIRY_INTERVAL_SECONDS', { min: 0, max: 30 }, problems);
  // Stale must be detected before the grace period ends (stm-connection: ACTIVE -> STALE -> CLOSED).
  if (Number.isInteger(heartbeatStaleSeconds) && Number.isInteger(reconnectGraceSeconds) && heartbeatStaleSeconds >= reconnectGraceSeconds) {
    problems.push('HEARTBEAT_STALE_SECONDS must be smaller than RECONNECT_GRACE_SECONDS');
  }

  // D8: the impersonable legacy endpoints may only be enabled on a loopback-only server.
  if (legacyStudentApi === true && !LOOPBACK_HOSTS.has(host)) {
    problems.push('LEGACY_STUDENT_API=true is only allowed when HOST is a loopback address (127.0.0.1, ::1 or localhost)');
  }

  if (problems.length > 0) throw new ConfigError(problems);

  return Object.freeze({
    port,
    host,
    jwtSecret,
    sessionsDir: SESSIONS_DIR,
    corsOrigins,
    legacyStudentApi,
    accessLog,
    teacherTokenTtlSeconds,
    bcryptCost,
    reconnectGraceSeconds,
    heartbeatStaleSeconds,
    labEndingWarningSeconds,
    expiryIntervalSeconds,
    eventBatchMaxCount,
    eventBatchMaxBytes,
    eventWindowToleranceSeconds,
    maxLabMinutes,
    schedulePastToleranceSeconds,
    attendancePresentPercent,
    attendancePartialPercent,
    attendanceLateMinutes,
    attendanceCountStale,
    loginRateLimit: Object.freeze({ perLoginId, perIp, windowSeconds }),
    // Other connection settings (PGHOST, PGPORT, PGUSER, PGPASSWORD) are read by `pg` itself.
    database: Object.freeze({ database: isSet(env, 'PGDATABASE') ? String(env.PGDATABASE).trim() : DEFAULTS.PGDATABASE }),
  });
}

// Loads backend/.env (from the working directory) and validates it. On failure prints the
// problems (setting names only) and exits with code 1.
function loadConfig({ env = process.env, loadDotenv = true } = {}) {
  if (loadDotenv) require('dotenv').config();
  try {
    return parseConfig(env);
  } catch (error) {
    if (!(error instanceof ConfigError)) throw error;
    for (const problem of error.problems) console.error(`FATAL: ${problem}.`);
    console.error('Fix the settings in backend/.env (see backend/.env.example). Refusing to start.');
    process.exit(1);
  }
}

module.exports = {
  loadConfig,
  parseConfig,
  ConfigError,
  DEFAULTS,
  MIN_JWT_SECRET_LENGTH,
  MIN_BCRYPT_COST,
  SESSIONS_DIR,
};
