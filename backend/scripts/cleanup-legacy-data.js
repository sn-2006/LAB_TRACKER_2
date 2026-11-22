#!/usr/bin/env node
'use strict';
// Legacy data cleanup (FR-AD-07; runbook step L4b). Run from backend/:
//   npm run cleanup-legacy-data -- --database <name>                       DRY RUN (read-only): counts only
//   npm run cleanup-legacy-data -- --database <name> --apply --yes         closes stale legacy sessions
// Non-"_test" databases additionally require --backup-verified (decision D12).
//
// Reported:
//   stale legacy sessions   open student_lab_sessions without a participation (scripts/start_lab.sh flow)
//                           that no running lab covers: no lab is active, or they started before it
//   duplicate open sessions students with more than one open session (blocks migration 0006)
//   invalid intervals       occurrences with end_time <= start_time (blocks migration 0004)
// --apply changes ONLY the stale legacy sessions: logout_time = login_time (their real end is unknown;
// zero length so they add no attendance) and close_reason LAB_ENDED. Everything else is reported only.
const { parseArgs, requireDatabase, assertWriteAllowed, createPool, describeTarget, runCli } = require('../src/db/cli-support');

const STALE_WHERE = `
  sls.logout_time IS NULL AND sls.participation_id IS NULL
  AND NOT EXISTS (
    SELECT 1 FROM active_lab_sessions als
    WHERE als.is_active = TRUE AND NOW() BETWEEN als.start_time AND als.end_time AND sls.login_time >= als.start_time
  )`;

async function hasColumn(client, table, column) {
  const r = await client.query('SELECT 1 FROM information_schema.columns WHERE table_schema = $1 AND table_name = $2 AND column_name = $3',
    ['public', table, column]);
  return r.rowCount === 1;
}

async function counts(client) {
  const stale = (await client.query(`SELECT count(*)::int AS n FROM student_lab_sessions sls WHERE ${STALE_WHERE}`)).rows[0].n;
  const dup = (await client.query(`SELECT count(*)::int AS n FROM (SELECT usn FROM student_lab_sessions WHERE logout_time IS NULL
    GROUP BY usn HAVING count(*) > 1) d`)).rows[0].n;
  const invalid = (await client.query('SELECT count(*)::int AS n FROM active_lab_sessions WHERE end_time <= start_time')).rows[0].n;
  return { stale, dup, invalid };
}

function print(title, c) {
  console.log(title);
  console.log(`  stale open legacy sessions (closed by --apply) ... ${c.stale}`);
  console.log(`  students with more than one open session ....... ${c.dup}`);
  console.log(`  occurrences with end_time <= start_time ........ ${c.invalid} (report only)`);
}

async function main(argv) {
  const { flags } = parseArgs(argv);
  const database = requireDatabase(flags);
  const apply = flags.apply === true;
  if (apply) assertWriteAllowed(flags, database);
  console.log(`Target database: ${describeTarget(database)}`);
  const pool = createPool(database);
  const client = await pool.connect();
  try {
    if (!(await hasColumn(client, 'student_lab_sessions', 'participation_id'))) {
      throw new Error('student_lab_sessions.participation_id does not exist: apply migration 0006 first (runbook L4)');
    }
    const before = await counts(client);
    print(apply ? 'Before:' : 'Dry run (read-only, nothing changed):', before);
    if (!apply) return 0;
    await client.query('BEGIN');
    const r = await client.query(`
      UPDATE student_lab_sessions sls SET logout_time = sls.login_time, close_reason = 'LAB_ENDED'
      WHERE ${STALE_WHERE} RETURNING student_lab_id`);
    await client.query('COMMIT');
    console.log(`Closed stale legacy sessions: ${r.rowCount}`);
    print('After:', await counts(client));
    return 0;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
    await pool.end();
  }
}

if (require.main === module) runCli(main);

module.exports = { main };
