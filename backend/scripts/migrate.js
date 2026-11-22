#!/usr/bin/env node
'use strict';
// Database migrations (FR-AD-01). Run from backend/:  npm run migrate -- <command> --database <name> [options]
//
// Read-only commands:
//   status                      applied / pending migrations and checksum state
//   plan [--to NNNN]            what `up` would apply (and the SQL with --sql)
//   fingerprint --check         compare the catalogue with migrations/0000_baseline.fingerprint.json
// Commands that change the database (require --yes; non-"_test" databases also --backup-verified):
//   baseline                    record 0000 on an EXISTING database whose catalogue matches the fingerprint
//   up [--to NNNN] [--skip-manual]  apply pending migrations (manual ones only when --to includes them;
//                                   --skip-manual leaves them pending and applies the later ones)
//   down [--steps N]            revert the most recent N migrations (default 1)
// Maintenance (test databases only):
//   fingerprint --write         regenerate the fingerprint file from a database built by 0000 alone
const fs = require('fs');
const path = require('path');
const {
  UsageError, parseArgs, isTestDatabase, requireDatabase, assertWriteAllowed, createPool, describeTarget, runCli,
} = require('../src/db/cli-support');
const { MigrationRunner, MIGRATIONS_DIR, diffFingerprints } = require('../src/db/migration-runner');

const FINGERPRINT_FILE = path.join(MIGRATIONS_DIR, '0000_baseline.fingerprint.json');
const VERSION = /^\d{4}$/;

async function main(argv) {
  const { positional, flags } = parseArgs(argv);
  const command = positional[0];
  const commands = ['status', 'plan', 'fingerprint', 'baseline', 'up', 'down'];
  if (!commands.includes(command)) throw new UsageError(`command must be one of: ${commands.join(', ')}`);
  const database = requireDatabase(flags);
  const to = flags.to;
  if (to !== undefined && (typeof to !== 'string' || !VERSION.test(to))) throw new UsageError('--to must be a 4-digit version');
  const steps = flags.steps === undefined ? 1 : Number(flags.steps);
  if (!Number.isInteger(steps) || steps < 1) throw new UsageError('--steps must be a positive integer');

  if (['baseline', 'up', 'down'].includes(command)) assertWriteAllowed(flags, database);
  if (command === 'fingerprint' && flags.write === true && !isTestDatabase(database)) {
    throw new UsageError('fingerprint --write is allowed only on a test database built by 0000 alone');
  }

  console.log(`Target database: ${describeTarget(database)}`);
  const pool = createPool(database);
  const runner = new MigrationRunner({ pool, log: (m) => console.log(m) });
  try {
    switch (command) {
      case 'status': {
        const s = await runner.status();
        console.log(`Tracking table: ${s.trackingTable ? 'present' : 'absent'} · user tables: ${s.userTables}`);
        for (const m of s.migrations) {
          console.log(`  ${m.version}  ${m.name.padEnd(22)} ${m.state}${m.manual ? ' (manual)' : ''}`);
        }
        return s.migrations.some((m) => /MISMATCH|MISSING/.test(m.state)) ? 1 : 0;
      }
      case 'plan': {
        const pending = await runner.plan({ to, skipManual: flags['skip-manual'] === true });
        if (pending.length === 0) console.log('Nothing to apply.');
        for (const m of pending) {
          console.log(`  would apply ${m.version}_${m.name}`);
          if (flags.sql === true) console.log(m.up);
        }
        return 0;
      }
      case 'fingerprint': {
        const actual = await runner.fingerprint();
        if (flags.write === true) {
          fs.writeFileSync(FINGERPRINT_FILE, JSON.stringify(actual, null, 2) + '\n');
          console.log(`Fingerprint written: ${path.relative(process.cwd(), FINGERPRINT_FILE)}`);
          return 0;
        }
        if (flags.check !== true) throw new UsageError('use fingerprint --check (read-only) or --write (test databases only)');
        const diff = diffFingerprints(JSON.parse(fs.readFileSync(FINGERPRINT_FILE, 'utf8')), actual);
        if (diff.length === 0) { console.log('Catalogue matches the 0000 baseline fingerprint.'); return 0; }
        console.log(`Catalogue differs from the baseline (${diff.length}):\n  ${diff.join('\n  ')}`);
        return 1;
      }
      case 'baseline':
        await runner.baseline({ expectedFingerprint: JSON.parse(fs.readFileSync(FINGERPRINT_FILE, 'utf8')) });
        return 0;
      case 'up': {
        const applied = await runner.up({ to, skipManual: flags['skip-manual'] === true });
        console.log(applied.length ? `Applied ${applied.length} migration(s).` : 'Nothing to apply.');
        return 0;
      }
      case 'down': {
        const reverted = await runner.down({ steps });
        console.log(`Reverted ${reverted.length} migration(s).`);
        return 0;
      }
      default:
        return 2;
    }
  } finally {
    await pool.end();
  }
}

if (require.main === module) runCli(main);

module.exports = { main, FINGERPRINT_FILE };
