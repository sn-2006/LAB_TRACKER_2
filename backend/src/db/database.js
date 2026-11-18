'use strict';
// PostgreSQL connection pool (design class: Database, one per process).
// Phase 4 (P4-1):
//   - TD-38 fixed: the database name comes from configuration (PGDATABASE, default lab_tracker).
//     Host, port, user and password are still read by `pg` from PGHOST/PGPORT/PGUSER/PGPASSWORD.
//   - TD-37 fixed: an error on an idle client is logged and the process keeps running. `pg`
//     discards the broken client and opens a new one on the next query.
const { Pool } = require('pg');

function createDatabase({ database = 'lab_tracker', PoolClass = Pool, logError = console.error } = {}) {
  const pool = new PoolClass({ database });

  pool.on('error', (err) => {
    // Message and code only: no connection string or credentials.
    logError(`Unexpected error on idle database client: ${err && err.message}${err && err.code ? ` (${err.code})` : ''}`);
  });

  return pool;
}

module.exports = { createDatabase };
