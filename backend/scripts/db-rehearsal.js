#!/usr/bin/env node
'use strict';
// Rollout rehearsal (runbook step L2): restores a backup into a scratch TEST database and runs the
// Phase 4 rollout steps there, never against the source database.
// Run from backend/:
//   npm run db-rehearsal -- --dump <file.dump> [--target lab_tracker_rehearsal_test] [--contract] [--keep]
// Steps on the scratch database:
//   1  drop + create the target, pg_restore --exit-on-error
//   2  fingerprint check against 0000_baseline.fingerprint.json        (read-only)
//   3  migrate baseline, then migrate up --skip-manual (0001, 0002, 0004-0009) (L3, L4)
//   4  hash-teacher-passwords dry run, --apply, and verification          (L5)
//   5  with --contract: --clear-plaintext and migrate up --to 0003        (L7)
//   6  checks: row counts unchanged; every teacher has a verifying hash; status clean
// The target is dropped at the end unless --keep. Output: counts and states only, no data values.
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { UsageError, parseArgs, isTestDatabase, createPool, runCli } = require('../src/db/cli-support');
const { runPg } = require('../src/db/pg-tools');
const { MigrationRunner, diffFingerprints } = require('../src/db/migration-runner');
const { FINGERPRINT_FILE } = require('./migrate');
const { rowCounts } = require('./db-backup');

const SCRIPTS = __dirname;

function tool(script, args) {
  const r = spawnSync(process.execPath, [path.join(SCRIPTS, script), ...args], { encoding: 'utf8', env: process.env });
  return { status: r.status, out: (r.stdout || '') + (r.stderr || '') };
}

async function admin(sql) {
  const pool = createPool('postgres');
  try { await pool.query(sql); } finally { await pool.end(); }
}

async function main(argv) {
  const { flags } = parseArgs(argv);
  const dump = flags.dump;
  if (typeof dump !== 'string' || !fs.existsSync(dump)) throw new UsageError('--dump <existing .dump file> is required');
  const target = flags.target === undefined ? 'lab_tracker_rehearsal_test' : flags.target;
  if (typeof target !== 'string' || !/^[a-z][a-z0-9_]*$/.test(target) || !isTestDatabase(target)) {
    throw new UsageError('--target must be a scratch database whose name ends in "_test"');
  }
  const report = [];
  const step = (msg) => { report.push(msg); console.log(msg); };

  step(`1  restore into ${target}`);
  await admin(`DROP DATABASE IF EXISTS ${target} WITH (FORCE)`); // validated name
  await admin(`CREATE DATABASE ${target}`);
  try {
    runPg('pg_restore', ['--exit-on-error', '--no-owner', '--no-privileges', '-d', target, path.resolve(dump)]);
    const pool = createPool(target);
    let failures = 0;
    try {
      const before = await rowCounts(pool);
      step(`   restored: ${Object.keys(before).length} tables, ${Object.values(before).reduce((a, b) => a + b, 0)} rows`);

      const runner = new MigrationRunner({ pool });
      const diff = diffFingerprints(JSON.parse(fs.readFileSync(FINGERPRINT_FILE, 'utf8')), await runner.fingerprint());
      step(`2  fingerprint check: ${diff.length === 0 ? 'matches baseline' : `${diff.length} difference(s)`}`);
      for (const d of diff) step(`     ${d}`);
      if (diff.length > 0) throw new Error('Baseline fingerprint mismatch: the rollout would stop at L3. Investigate before continuing.');

      await runner.baseline({ expectedFingerprint: JSON.parse(fs.readFileSync(FINGERPRINT_FILE, 'utf8')) });
      const applied = await runner.up({ skipManual: true });
      step(`3  baseline recorded; applied: ${applied.join(', ') || 'none'}`);

      const dry = tool('hash-teacher-passwords.js', ['--database', target]);
      const apply = tool('hash-teacher-passwords.js', ['--database', target, '--apply', '--yes']);
      step(`4  hash dry run exit ${dry.status}; --apply exit ${apply.status}`);
      for (const line of apply.out.split('\n').filter((l) => /Hashed:|plaintext only|hash \+ plaintext/.test(l))) step(`     ${line.trim()}`);
      if (apply.status !== 0) failures++;

      if (flags.contract === true) {
        const clear = tool('hash-teacher-passwords.js', ['--database', target, '--clear-plaintext', '--yes']);
        step(`5  --clear-plaintext exit ${clear.status}`);
        for (const line of clear.out.split('\n').filter((l) => /Plaintext cleared/.test(l))) step(`     ${line.trim()}`);
        if (clear.status !== 0) failures++;
        else step(`   applied: ${(await runner.up({ to: '0003', skipManual: true })).join(', ')}`);
      } else {
        step('5  contract step skipped (use --contract to rehearse L7)');
      }

      // Pre-existing tables must keep their row counts (NFR-COMP-02); tables created by the migrations
      // (e.g. lab_participations, attendance_records) are reported separately.
      const after = await rowCounts(pool);
      const same = Object.keys(before).every((t) => after[t] === before[t]);
      const created = Object.keys(after).filter((t) => !(t in before) && t !== 'schema_migrations');
      if (created.length) step(`   new tables: ${created.map((t) => `${t} (${after[t]})`).join(', ')}`);
      const t = (await pool.query(`SELECT count(*)::int AS total, count(*) FILTER (WHERE password_hash IS NULL)::int AS unhashed,
        count(*) FILTER (WHERE password IS NOT NULL)::int AS plaintext FROM teachers`)).rows[0];
      const status = await runner.status();
      step(`6  row counts unchanged: ${same ? 'yes' : 'NO'} · teachers ${t.total}, without hash ${t.unhashed}, with plaintext ${t.plaintext}`);
      step(`   migration states: ${status.migrations.map((m) => `${m.version}=${m.state}`).join(', ')}`);
      if (!same || t.unhashed > 0 || (flags.contract === true && t.plaintext > 0)) failures++;
    } finally {
      await pool.end();
    }
    step(failures === 0 ? 'REHEARSAL PASSED' : `REHEARSAL FAILED (${failures} check(s))`);
    return failures === 0 ? 0 : 1;
  } finally {
    if (flags.keep !== true) {
      await admin(`DROP DATABASE IF EXISTS ${target} WITH (FORCE)`);
      console.log(`   ${target} dropped`);
    }
  }
}

if (require.main === module) runCli(main);

module.exports = { main };
