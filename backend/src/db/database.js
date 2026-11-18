'use strict';
// PostgreSQL connection pool (design class: Database, module singleton per process).
// Phase 3: identical to the former inline code in server.js.
// KNOWN DEFECT (TD-38): database name is hard-coded and PGDATABASE is ignored — Phase 4.
// KNOWN DEFECT (TD-37): an idle-client error terminates the process — Phase 4.
const { Pool } = require('pg');

function createDatabase() {
  const pool = new Pool({
    database: 'lab_tracker',
  });

  pool.on('error', (err, client) => {
    console.error('Unexpected error on idle client', err);
    process.exit(-1);
  });

  return pool;
}

module.exports = { createDatabase };
