'use strict';
// P4-1: configuration validation (FR-AD-05, SEC-01, SEC-07, SEC-15, TD-38, D5–D8).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { parseConfig, ConfigError, DEFAULTS } = require('../../src/config');

// Dummy value for tests only (letters, never a real secret).
const SECRET = 'configtestsecretvalueabcdefghijklmnopqrstuvwxyz';
const base = (extra = {}) => ({ JWT_SECRET: SECRET, ...extra });

function problemsOf(env) {
  try {
    parseConfig(env);
  } catch (error) {
    assert.ok(error instanceof ConfigError);
    return error.problems;
  }
  return [];
}

test('defaults keep the Phase 3 behaviour', () => {
  const c = parseConfig(base());
  assert.equal(c.port, 3001);
  assert.equal(c.host, '0.0.0.0');
  assert.deepEqual([...c.corsOrigins], ['http://localhost:5173']);
  assert.equal(c.legacyStudentApi, false);
  assert.equal(c.accessLog, true);
  assert.equal(c.teacherTokenTtlSeconds, 12 * 3600);
  assert.equal(c.bcryptCost, 10);
  assert.deepEqual({ ...c.loginRateLimit }, { perLoginId: 5, perIp: 100, windowSeconds: 300 });
  assert.equal(c.database.database, 'lab_tracker');
  assert.ok(Object.isFrozen(c));
  assert.equal(DEFAULTS.BCRYPT_COST, 10);
});

test('JWT_SECRET missing or shorter than 32 characters is rejected', () => {
  assert.equal(problemsOf({}).length, 1);
  assert.match(problemsOf({ JWT_SECRET: 'a'.repeat(31) })[0], /JWT_SECRET/);
  assert.deepEqual(problemsOf({ JWT_SECRET: 'a'.repeat(32) }), []);
});

test('problem messages never contain the offending values', () => {
  const env = {
    JWT_SECRET: 'shortsecretvaluexyz',
    PORT: 'portvalueqqq', BCRYPT_COST: 'costvalueqqq', CORS_ORIGINS: 'originvalueqqq',
    LEGACY_STUDENT_API: 'flagvalueqqq', TEACHER_TOKEN_TTL: 'ttlvalueqqq',
  };
  const text = problemsOf(env).join('\n');
  for (const value of Object.values(env)) assert.ok(!text.includes(value), `value leaked: ${value}`);
});

test('PGDATABASE is honoured (TD-38)', () => {
  assert.equal(parseConfig(base({ PGDATABASE: 'lab_tracker_test' })).database.database, 'lab_tracker_test');
  assert.equal(parseConfig(base({ PGDATABASE: '  ' })).database.database, 'lab_tracker');
});

test('PORT must be an integer 1-65535', () => {
  assert.equal(parseConfig(base({ PORT: '4000' })).port, 4000);
  for (const bad of ['0', '65536', 'abc', '30.5', '-1']) assert.equal(problemsOf(base({ PORT: bad })).length, 1, bad);
});

test('HOST is configurable', () => {
  assert.equal(parseConfig(base({ HOST: '127.0.0.1' })).host, '127.0.0.1');
});

test('CORS_ORIGINS accepts exact origins only', () => {
  const c = parseConfig(base({ CORS_ORIGINS: 'http://localhost:5173, http://192.168.1.20:5173/ ,http://localhost:5173' }));
  assert.deepEqual([...c.corsOrigins], ['http://localhost:5173', 'http://192.168.1.20:5173']);
  for (const bad of ['*', 'localhost:5173', 'http://localhost:5173/app', 'ftp://x.example', 'http://a.example?x=1', ' , ']) {
    assert.equal(problemsOf(base({ CORS_ORIGINS: bad })).length, 1, bad);
  }
});

test('LEGACY_STUDENT_API is false by default and parses true/false only', () => {
  assert.equal(parseConfig(base({ LEGACY_STUDENT_API: 'false' })).legacyStudentApi, false);
  assert.equal(parseConfig(base({ LEGACY_STUDENT_API: 'TRUE', HOST: '127.0.0.1' })).legacyStudentApi, true);
  assert.equal(problemsOf(base({ LEGACY_STUDENT_API: 'yes', HOST: '127.0.0.1' })).length, 1);
});

test('ACCESS_LOG parses true/false only', () => {
  assert.equal(parseConfig(base({ ACCESS_LOG: 'false' })).accessLog, false);
  assert.equal(problemsOf(base({ ACCESS_LOG: 'off' })).length, 1);
});

test('LEGACY_STUDENT_API=true is refused unless HOST is loopback (D8)', () => {
  assert.match(problemsOf(base({ LEGACY_STUDENT_API: 'true' }))[0], /loopback/);
  assert.equal(problemsOf(base({ LEGACY_STUDENT_API: 'true', HOST: '0.0.0.0' })).length, 1);
  assert.equal(problemsOf(base({ LEGACY_STUDENT_API: 'true', HOST: '192.168.1.20' })).length, 1);
  for (const host of ['127.0.0.1', '::1', 'localhost']) {
    assert.deepEqual(problemsOf(base({ LEGACY_STUDENT_API: 'true', HOST: host })), [], host);
  }
});

test('TEACHER_TOKEN_TTL accepts s/m/h/d or seconds, up to 7 days', () => {
  assert.equal(parseConfig(base({ TEACHER_TOKEN_TTL: '30m' })).teacherTokenTtlSeconds, 1800);
  assert.equal(parseConfig(base({ TEACHER_TOKEN_TTL: '1d' })).teacherTokenTtlSeconds, 86400);
  assert.equal(parseConfig(base({ TEACHER_TOKEN_TTL: '90' })).teacherTokenTtlSeconds, 90);
  for (const bad of ['0', '8d', '12 hours', '-1h', 'h']) assert.equal(problemsOf(base({ TEACHER_TOKEN_TTL: bad })).length, 1, bad);
});

test('BCRYPT_COST is 10-15 (D5: minimum 10)', () => {
  assert.equal(parseConfig(base({ BCRYPT_COST: '12' })).bcryptCost, 12);
  for (const bad of ['9', '16', 'ten']) assert.equal(problemsOf(base({ BCRYPT_COST: bad })).length, 1, bad);
});

test('rate-limit values must be positive integers', () => {
  const c = parseConfig(base({ LOGIN_RATE_LIMIT_PER_ID: '3', LOGIN_RATE_LIMIT_PER_IP: '50', LOGIN_RATE_LIMIT_WINDOW_SECONDS: '60' }));
  assert.deepEqual({ ...c.loginRateLimit }, { perLoginId: 3, perIp: 50, windowSeconds: 60 });
  assert.equal(problemsOf(base({ LOGIN_RATE_LIMIT_PER_ID: '0' })).length, 1);
  assert.equal(problemsOf(base({ LOGIN_RATE_LIMIT_PER_IP: 'x' })).length, 1);
});

test('Phase 6 connection settings: SRS defaults, ranges, stale < grace, expiry interval 0-30', () => {
  const c = parseConfig(base());
  assert.deepEqual([c.heartbeatStaleSeconds, c.reconnectGraceSeconds, c.labEndingWarningSeconds, c.expiryIntervalSeconds], [30, 300, 120, 30]);
  assert.equal(parseConfig(base({ EXPIRY_INTERVAL_SECONDS: '0' })).expiryIntervalSeconds, 0);
  assert.equal(problemsOf(base({ EXPIRY_INTERVAL_SECONDS: '31' })).length, 1);
  assert.match(problemsOf(base({ HEARTBEAT_STALE_SECONDS: '60', RECONNECT_GRACE_SECONDS: '60' }))[0], /smaller than RECONNECT_GRACE_SECONDS/);
  assert.equal(problemsOf(base({ RECONNECT_GRACE_SECONDS: '5' })).length, 1);
});

test('Phase 7 event settings: SRS defaults and ranges', () => {
  const c = parseConfig(base());
  assert.deepEqual([c.eventBatchMaxCount, c.eventBatchMaxBytes, c.eventWindowToleranceSeconds], [100, 524288, 60]);
  assert.equal(problemsOf(base({ EVENT_BATCH_MAX_COUNT: '0' })).length, 1);
  assert.equal(problemsOf(base({ EVENT_BATCH_MAX_BYTES: '1000' })).length, 1);
  assert.equal(parseConfig(base({ EVENT_WINDOW_TOLERANCE_SECONDS: '0' })).eventWindowToleranceSeconds, 0);
});

test('all problems are reported together', () => {
  assert.equal(problemsOf({ PORT: 'x', BCRYPT_COST: '1' }).length, 3);
});

test('loadConfig exits with code 1 and does not print the secret value', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'labtracker-config-'));
  try {
    const configPath = path.resolve(__dirname, '../../src/config.js');
    const secretLike = 'tooshortbutsecretvalue';
    const env = { ...process.env, JWT_SECRET: secretLike };
    for (const k of Object.keys(env)) if (k.startsWith('PG')) delete env[k];
    const r = spawnSync(process.execPath, ['-e', `require(${JSON.stringify(configPath)}).loadConfig()`], {
      cwd: dir, env, encoding: 'utf8',
    });
    assert.equal(r.status, 1);
    assert.match(r.stderr, /FATAL: JWT_SECRET is missing or shorter than 32 characters/);
    assert.ok(!r.stderr.includes(secretLike) && !r.stdout.includes(secretLike));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
