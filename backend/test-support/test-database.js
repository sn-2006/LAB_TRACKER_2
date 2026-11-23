'use strict';
// PostgreSQL test-database helper (Phase 4, decision D2).
// Safety rules:
//   - only database names matching /^[a-z][a-z0-9_]*_test$/ are accepted; `lab_tracker` never is
//   - connection settings (host, port, user, password) come from backend/.env or the environment;
//     the database name is ALWAYS given explicitly and never taken from PGDATABASE
//   - nothing here prints credentials
//   - schema resets verify current_database() on the live connection before dropping anything
const fs = require('fs');
const path = require('path');
const { Pool } = require('pg');

const TEST_DB_NAME = /^[a-z][a-z0-9_]*_test$/;
const ENV_FILE = path.join(__dirname, '..', '.env');

function assertTestDatabaseName(name) {
  if (typeof name !== 'string' || !TEST_DB_NAME.test(name) || name === 'lab_tracker') {
    throw new Error('Refusing: test database names must end in "_test" (e.g. lab_tracker_test)');
  }
  return name;
}

// PG connection settings without PGDATABASE: environment first, then backend/.env.
function connectionSettings() {
  let fileEnv = {};
  if (fs.existsSync(ENV_FILE)) fileEnv = require('dotenv').parse(fs.readFileSync(ENV_FILE));
  const pick = (k) => (process.env[k] !== undefined ? process.env[k] : fileEnv[k]);
  const s = { host: pick('PGHOST'), port: pick('PGPORT') ? Number(pick('PGPORT')) : undefined, user: pick('PGUSER'), password: pick('PGPASSWORD') };
  return Object.fromEntries(Object.entries(s).filter(([, v]) => v !== undefined));
}

// Environment for child processes (CLI tests): connection settings + the explicit test database.
function childEnv(database) {
  assertTestDatabaseName(database);
  const s = connectionSettings();
  const env = { ...process.env };
  for (const k of Object.keys(env)) if (k.startsWith('PG')) delete env[k];
  if (s.host) env.PGHOST = s.host;
  if (s.port) env.PGPORT = String(s.port);
  if (s.user) env.PGUSER = s.user;
  if (s.password) env.PGPASSWORD = s.password;
  env.PGDATABASE = database;
  return env;
}

function poolFor(database) {
  return new Pool({ ...connectionSettings(), database: assertTestDatabaseName(database), max: 4 });
}

async function withAdmin(fn) {
  const admin = new Pool({ ...connectionSettings(), database: 'postgres', max: 1 });
  try { return await fn(admin); } finally { await admin.end(); }
}

async function ensureDatabase(name) {
  assertTestDatabaseName(name);
  await withAdmin(async (admin) => {
    const r = await admin.query('SELECT 1 FROM pg_database WHERE datname = $1', [name]);
    if (r.rowCount === 0) await admin.query(`CREATE DATABASE ${name}`); // name validated above
  });
}

async function dropDatabase(name) {
  assertTestDatabaseName(name);
  await withAdmin((admin) => admin.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`));
}

// Empties the public schema of a TEST database (after re-checking which database we are in).
async function resetSchema(pool, expectedName) {
  assertTestDatabaseName(expectedName);
  const { rows } = await pool.query('SELECT current_database() AS db');
  if (rows[0].db !== expectedName) throw new Error('Refusing to reset: connected to an unexpected database');
  await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
}

// Gate for integration tests: set LAB_TRACKER_TEST_DATABASE (see `npm run test:db`).
function integrationDatabase() {
  const name = process.env.LAB_TRACKER_TEST_DATABASE;
  return name ? assertTestDatabaseName(name) : null;
}

// Newest migration: integration tests migrate to it (0003 included, as the tests run on fresh data).
const LATEST_MIGRATION = '0011';

module.exports = {
  LATEST_MIGRATION, assertTestDatabaseName, connectionSettings, childEnv, poolFor, ensureDatabase, dropDatabase, resetSchema, integrationDatabase,
};
