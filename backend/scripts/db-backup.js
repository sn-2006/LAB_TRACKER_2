#!/usr/bin/env node
'use strict';
// Logical backup of one database with verification (runbook step L1; FR-AD-01 precondition).
// Run from backend/:
//   npm run db-backup -- --database <name> --out <directory outside the repository>
//                        [--verify-restore <scratch_db_test>]
// Creates <out>/<database>-<timestamp>/ containing:
//   <database>.dump        full backup (pg_dump -Fc --no-owner --no-privileges)
//   <database>.schema.sql  schema only
//   row-counts.json        exact row count per table at backup time
//   SHA256SUMS             checksums of the files above
// Verification: pg_restore --list must read the archive. With --verify-restore, the dump is restored
// into the named scratch TEST database (re-created), its row counts are compared with the source,
// and the scratch database is dropped again.
// pg_dump only reads the source database. Credentials come from backend/.env and are never printed.
// The backup directory must be outside the repository (backups are never committed).
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { UsageError, parseArgs, requireDatabase, isTestDatabase, createPool, describeTarget, runCli } = require('../src/db/cli-support');
const { runPg } = require('../src/db/pg-tools');

const REPO_ROOT = path.resolve(__dirname, '..', '..');

function sha256(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

async function rowCounts(pool) {
  const tables = (await pool.query(
    "SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename")).rows.map((r) => r.tablename);
  const counts = {};
  for (const t of tables) {
    // Table names come from the catalogue, quoted as identifiers.
    counts[t] = (await pool.query(`SELECT count(*)::int AS n FROM public."${t.replace(/"/g, '""')}"`)).rows[0].n;
  }
  return counts;
}

async function recreateScratch(name) {
  const admin = createPool('postgres');
  try {
    await admin.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`); // name validated: ends in _test
    await admin.query(`CREATE DATABASE ${name}`);
  } finally {
    await admin.end();
  }
}

async function dropScratch(name) {
  const admin = createPool('postgres');
  try { await admin.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`); } finally { await admin.end(); }
}

async function main(argv) {
  const { flags } = parseArgs(argv);
  const database = requireDatabase(flags);
  if (typeof flags.out !== 'string') throw new UsageError('--out <directory> is required');
  const outRoot = path.resolve(flags.out);
  const rel = path.relative(REPO_ROOT, outRoot);
  if (!rel.startsWith('..') && !path.isAbsolute(rel)) throw new UsageError('--out must be outside the repository');
  const scratch = flags['verify-restore'];
  if (scratch !== undefined) {
    if (typeof scratch !== 'string' || !isTestDatabase(scratch) || !/^[a-z][a-z0-9_]*$/.test(scratch)) {
      throw new UsageError('--verify-restore needs a scratch database name ending in "_test"');
    }
    if (scratch === database) throw new UsageError('--verify-restore must name a different database than the source');
  }

  console.log(`Source database: ${describeTarget(database)} (read-only)`);
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const dir = path.join(outRoot, `${database}-${stamp}`);
  fs.mkdirSync(dir, { recursive: true });
  const dump = path.join(dir, `${database}.dump`);
  const schema = path.join(dir, `${database}.schema.sql`);
  const countsFile = path.join(dir, 'row-counts.json');

  const pool = createPool(database); // also loads backend/.env into process.env for the pg_* children
  let source;
  try {
    source = await rowCounts(pool);
    runPg('pg_dump', ['-Fc', '--no-owner', '--no-privileges', '-d', database, '-f', dump]);
    runPg('pg_dump', ['--schema-only', '--no-owner', '--no-privileges', '-d', database, '-f', schema]);
    const after = await rowCounts(pool);
    if (JSON.stringify(after) !== JSON.stringify(source)) {
      console.log('Warning: row counts changed while the backup ran (database in use); counts recorded before the dump.');
    }
  } finally {
    await pool.end();
  }
  fs.writeFileSync(countsFile, JSON.stringify(source, null, 2) + '\n');

  const toc = runPg('pg_restore', ['--list', dump]);
  const tableData = (toc.match(/ TABLE DATA /g) || []).length;
  console.log(`Archive readable: ${toc.split('\n').filter((l) => l && !l.startsWith(';')).length} TOC entries, ${tableData} table-data entries`);

  const sums = [dump, schema, countsFile].map((f) => `${sha256(f)}  ${path.basename(f)}`).join('\n') + '\n';
  fs.writeFileSync(path.join(dir, 'SHA256SUMS'), sums);

  if (scratch) {
    await recreateScratch(scratch);
    try {
      runPg('pg_restore', ['--exit-on-error', '--no-owner', '--no-privileges', '-d', scratch, dump]);
      const restoredPool = createPool(scratch);
      let restored;
      try { restored = await rowCounts(restoredPool); } finally { await restoredPool.end(); }
      if (JSON.stringify(restored) !== JSON.stringify(source)) {
        throw new Error(`Restore check failed: row counts differ (source ${JSON.stringify(source)}, restored ${JSON.stringify(restored)})`);
      }
      console.log(`Restore check passed: ${Object.keys(source).length} tables, row counts identical (scratch ${scratch})`);
    } finally {
      await dropScratch(scratch);
    }
  }

  console.log(`Backup written: ${dir}`);
  console.log('Files: ' + fs.readdirSync(dir).join(', '));
  return 0;
}

if (require.main === module) runCli(main);

module.exports = { main, rowCounts };
