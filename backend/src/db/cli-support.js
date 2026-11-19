'use strict';
// Shared safety rules for the database command-line tools (migrate, hash-teacher-passwords,
// set-password). Decision D12: no live database change without explicit, separate approval.
//   - the target database is ALWAYS named explicitly with --database (PGDATABASE is ignored)
//   - commands that write require --yes
//   - writing to a database whose name does not end in "_test" additionally requires
//     --backup-verified (the operator confirms a verified backup exists, runbook step L1)
//   - output names host, port and database only: never user names, passwords or hashes
//   - guards run BEFORE any connection is opened
const fs = require('fs');
const path = require('path');

const ENV_FILE = path.join(__dirname, '..', '..', '.env');
const DB_NAME = /^[a-z][a-z0-9_]*$/;

class UsageError extends Error {
  constructor(message) {
    super(message);
    this.name = 'UsageError';
  }
}

function parseArgs(argv) {
  const positional = [];
  const flags = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) { positional.push(a); continue; }
    const name = a.slice(2);
    const next = argv[i + 1];
    if (next !== undefined && !next.startsWith('--')) { flags[name] = next; i++; } else flags[name] = true;
  }
  return { positional, flags };
}

function isTestDatabase(name) {
  return /_test$/.test(name);
}

function requireDatabase(flags) {
  const name = flags.database;
  if (typeof name !== 'string' || !DB_NAME.test(name)) {
    throw new UsageError('--database <name> is required (lowercase letters, digits and underscores)');
  }
  return name;
}

function assertWriteAllowed(flags, database) {
  if (flags.yes !== true) throw new UsageError('This command changes the database: add --yes to confirm');
  if (!isTestDatabase(database) && flags['backup-verified'] !== true) {
    throw new UsageError(`"${database}" is not a test database: changes require --backup-verified ` +
      '(confirm that a verified backup exists, see docs/operations/migration-runbook.md step L1)');
  }
}

// Connection settings from the environment, then backend/.env (never overriding the environment).
function loadConnectionEnv() {
  if (fs.existsSync(ENV_FILE)) require('dotenv').config({ path: ENV_FILE, quiet: true });
}

function createPool(database) {
  loadConnectionEnv();
  const { Pool } = require('pg');
  return new Pool({ database, max: 2 });
}

function describeTarget(database) {
  return `${process.env.PGHOST || 'localhost'}:${process.env.PGPORT || 5432}/${database}`;
}

// Runs a CLI main function with uniform error handling and exit codes (0 ok, 1 failure, 2 usage).
function runCli(main) {
  main(process.argv.slice(2)).then(
    (code) => process.exit(code || 0),
    (error) => {
      if (error instanceof UsageError) {
        console.error(`Usage error: ${error.message}`);
        process.exit(2);
      }
      console.error(`Error: ${error.message}`);
      process.exit(1);
    });
}

module.exports = {
  UsageError, parseArgs, isTestDatabase, requireDatabase, assertWriteAllowed, createPool, describeTarget, runCli,
};
