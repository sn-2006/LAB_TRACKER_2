'use strict';
// Phase 8 (8.1): live rollout order on a live-like database. The manual migration 0003 (forbid plaintext)
// must run LAST, after the new code is deployed and passwords are hashed and cleared, while 0004-0009
// are needed before deployment. `--skip-manual` makes that possible without changing any migration file.
// Skipped unless LAB_TRACKER_TEST_DATABASE is set (npm run test:db).
const { test, describe, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { integrationDatabase, poolFor, resetSchema, childEnv } = require('../../test-support/test-database');
const { MigrationRunner, MigrationError, loadMigrations, MIGRATIONS_DIR } = require('../../src/db/migration-runner');

const DB = integrationDatabase();
const FINGERPRINT = path.join(MIGRATIONS_DIR, '0000_baseline.fingerprint.json');
const MIGRATE = path.join(__dirname, '..', '..', 'scripts', 'migrate.js');
const HASH = '$2b$10$' + 'a'.repeat(53);

describe('rollout order (PostgreSQL)', { skip: !DB && 'set LAB_TRACKER_TEST_DATABASE (npm run test:db)' }, () => {
  let pool;
  const runner = () => new MigrationRunner({ pool });
  const states = async () => (await runner().status()).migrations.map((m) => m.state);
  // Every non-manual migration after 0003: 0004-0009 (Phase 5-7) and later phases (0010+).
  const LATER = () => loadMigrations().filter((m) => m.version > '0003' && !m.manual).map((m) => m.version);

  before(() => { pool = poolFor(DB); });
  after(async () => { await resetSchema(pool, DB); await pool.end(); });
  beforeEach(async () => {
    await resetSchema(pool, DB);
    await pool.query(loadMigrations().find((m) => m.version === '0000').up);
    await pool.query("INSERT INTO teachers (teacher_code, login_id, password, name) VALUES ('T1', 'demo', 'fictional-plain', 'Demo')");
    await runner().baseline({ expectedFingerprint: JSON.parse(fs.readFileSync(FINGERPRINT, 'utf8')) });
  });

  test('plain up still stops before 0003; --skip-manual applies 0004-0009 and leaves 0003 pending', async () => {
    assert.deepEqual(await runner().up(), ['0001', '0002']);
    assert.deepEqual(await runner().up({ skipManual: true }), LATER());
    assert.ok(LATER().includes('0009'));
    assert.deepEqual(await states(), ['baseline', 'applied', 'applied', 'pending', ...LATER().map(() => 'applied')]);
    assert.deepEqual(await runner().up(), [], 'no GAP error, nothing implicit');
    assert.deepEqual(await runner().up({ to: LATER().at(-1), skipManual: true }), [], '--skip-manual never applies 0003 implicitly');
    assert.equal((await runner().plan({ skipManual: true })).length, 0);
  });

  test('0003 last: refused while plaintext remains, applied when named after clearing; down reverts it first', async () => {
    await runner().up({ skipManual: true });
    const noHash = await runner().up({ to: '0003', skipManual: true }).catch((e) => e);
    assert.ok(noHash instanceof MigrationError);
    assert.match(noHash.message, /some teachers have no password hash/);
    await pool.query('UPDATE teachers SET password_hash = $1', [HASH]);          // L5 (plaintext kept)
    const plain = await runner().up({ to: '0003', skipManual: true }).catch((e) => e);
    assert.match(plain.message, /plaintext passwords still present/);
    await pool.query('UPDATE teachers SET password = NULL');                       // L7 --clear-plaintext
    assert.deepEqual(await runner().up({ to: '0003', skipManual: true }), ['0003']);
    assert.ok((await states()).every((s) => ['baseline', 'applied'].includes(s)));
    assert.deepEqual(await runner().down(), ['0003'], 'most recently applied first');
    assert.deepEqual(await runner().down(), [LATER().at(-1)]);
  });

  test('a non-manual pending migration below applied ones is still a GAP', async () => {
    await runner().up({ skipManual: true });
    await pool.query("DELETE FROM schema_migrations WHERE version = '0004'");
    const err = await runner().up().catch((e) => e);
    assert.equal(err.code, 'GAP');
  });

  test('CLI: up --skip-manual and plan --skip-manual', () => {
    const run = (...args) => spawnSync(process.execPath, [MIGRATE, ...args], { env: childEnv(DB), encoding: 'utf8' });
    const plan = run('plan', '--database', DB, '--skip-manual');
    assert.equal(plan.status, 0, plan.stderr);
    assert.match(plan.stdout, /would apply 0004_occurrence_lifecycle/);
    assert.doesNotMatch(plan.stdout, /0003/);
    const up = run('up', '--database', DB, '--yes', '--skip-manual');
    assert.equal(up.status, 0, up.stderr);
    assert.match(run('status', '--database', DB).stdout, /0003 {2}forbid_plaintext\s+pending \(manual\)/);
  });
});
