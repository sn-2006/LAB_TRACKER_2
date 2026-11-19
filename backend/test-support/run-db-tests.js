'use strict';
// Runs the PostgreSQL integration tests against an approved TEST database (decision D2):
//   npm run test:db                       uses lab_tracker_test
//   npm run test:db -- other_name_test    any other name must also end in "_test"
// The database is created if missing. Tests run one file at a time (they share the database).
const path = require('path');
const fs = require('fs');
const { spawnSync } = require('child_process');
const { assertTestDatabaseName, ensureDatabase } = require('./test-database');

async function main() {
  const database = assertTestDatabaseName(process.argv[2] || 'lab_tracker_test');
  await ensureDatabase(database);
  const dir = path.join(__dirname, '..', 'test', 'db');
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.test.js')).map((f) => path.join(dir, f));
  const r = spawnSync(process.execPath, ['--test', '--test-concurrency=1', ...files], {
    stdio: 'inherit',
    env: { ...process.env, LAB_TRACKER_TEST_DATABASE: database },
  });
  process.exit(r.status === null ? 1 : r.status);
}

main().catch((error) => { console.error(`Error: ${error.message}`); process.exit(1); });
