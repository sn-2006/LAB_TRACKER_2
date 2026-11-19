#!/usr/bin/env node
'use strict';
// Converts teacher plaintext passwords to bcrypt hashes (FR-AD-03, SEC-02, D3 option A, D4).
// Run from backend/:  npm run hash-teacher-passwords -- --database <name> [mode]
//
//   (no mode)                 DRY RUN, read-only: counts only, changes nothing
//   --apply --yes             sets password_hash for every teacher that has a plaintext password and no
//                             hash; each new hash is verified before it is stored; plaintext is KEPT
//   --clear-plaintext --yes   (D4, separate approval) sets password = NULL only where the stored hash
//                             verifies against the plaintext; mismatches are reported and left alone
// Non-"_test" databases additionally require --backup-verified. Requires migration 0002.
// Output contains counts only: never login IDs, passwords or hashes.
const {
  UsageError, parseArgs, requireDatabase, assertWriteAllowed, createPool, describeTarget, runCli,
} = require('../src/db/cli-support');
const { BcryptPasswordHasher, passwordByteLength, MAX_PASSWORD_BYTES, MIN_PASSWORD_LENGTH } = require('../src/security/password-hasher');

function costFrom(flags) {
  const raw = flags.cost !== undefined ? flags.cost : (process.env.BCRYPT_COST || '10');
  const cost = Number(raw);
  if (!Number.isInteger(cost) || cost < 10 || cost > 15) throw new UsageError('--cost / BCRYPT_COST must be 10-15');
  return cost;
}

async function requireCredentialsMigration(client) {
  const r = await client.query(
    "SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'teachers' AND column_name = 'password_hash'");
  if (r.rowCount === 0) throw new Error('teachers.password_hash does not exist: apply migration 0002 first');
}

async function counts(client) {
  const r = await client.query(`
    SELECT count(*)::int AS total,
           count(*) FILTER (WHERE password_hash IS NOT NULL AND password IS NULL)::int AS hash_only,
           count(*) FILTER (WHERE password_hash IS NULL AND password IS NOT NULL)::int AS plaintext_only,
           count(*) FILTER (WHERE password_hash IS NOT NULL AND password IS NOT NULL)::int AS both,
           count(*) FILTER (WHERE password_hash IS NULL AND password IS NULL)::int AS neither,
           count(*) FILTER (WHERE password_hash IS NULL AND octet_length(password) > $1)::int AS too_long,
           count(*) FILTER (WHERE password IS NOT NULL AND char_length(password) < $2)::int AS below_policy
    FROM teachers`, [MAX_PASSWORD_BYTES, MIN_PASSWORD_LENGTH]);
  return r.rows[0];
}

function printCounts(title, c) {
  console.log(`${title}`);
  console.log(`  teachers total ............................ ${c.total}`);
  console.log(`  hash only (migrated, plaintext cleared) ... ${c.hash_only}`);
  console.log(`  plaintext only (to hash with --apply) ..... ${c.plaintext_only}`);
  console.log(`  hash + plaintext (to clear after verify) .. ${c.both}`);
  console.log(`  no credential at all ...................... ${c.neither}`);
  console.log(`  plaintext over ${MAX_PASSWORD_BYTES} bytes (cannot hash) ..... ${c.too_long}`);
  console.log(`  plaintext shorter than ${MIN_PASSWORD_LENGTH} characters ...... ${c.below_policy} (consider a reset with set-password)`);
}

async function apply(client, hasher) {
  await client.query('BEGIN');
  try {
    const rows = (await client.query(
      'SELECT teacher_id, password FROM teachers WHERE password_hash IS NULL AND password IS NOT NULL ORDER BY teacher_id FOR UPDATE')).rows;
    let hashed = 0;
    let skipped = 0;
    for (const row of rows) {
      if (passwordByteLength(row.password) > MAX_PASSWORD_BYTES) { skipped++; continue; }
      const hash = await hasher.hash(row.password);
      if (!(await hasher.compare(row.password, hash))) throw new Error('internal check failed: new hash does not verify');
      await client.query('UPDATE teachers SET password_hash = $1 WHERE teacher_id = $2 AND password_hash IS NULL', [hash, row.teacher_id]);
      hashed++;
    }
    await client.query('COMMIT');
    console.log(`Hashed: ${hashed} · skipped (over ${MAX_PASSWORD_BYTES} bytes, reset with set-password): ${skipped}`);
    return skipped > 0 ? 1 : 0;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  }
}

async function clearPlaintext(client, hasher) {
  await client.query('BEGIN');
  try {
    const rows = (await client.query(
      'SELECT teacher_id, password, password_hash FROM teachers WHERE password_hash IS NOT NULL AND password IS NOT NULL ORDER BY teacher_id FOR UPDATE')).rows;
    let cleared = 0;
    let mismatched = 0;
    for (const row of rows) {
      if (await hasher.compare(row.password, row.password_hash)) {
        await client.query('UPDATE teachers SET password = NULL WHERE teacher_id = $1', [row.teacher_id]);
        cleared++;
      } else {
        mismatched++;
      }
    }
    await client.query('COMMIT');
    console.log(`Plaintext cleared: ${cleared} · not cleared (hash does not verify): ${mismatched}`);
    return mismatched > 0 ? 1 : 0;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  }
}

async function main(argv) {
  const { flags } = parseArgs(argv);
  const database = requireDatabase(flags);
  if (flags.apply === true && flags['clear-plaintext'] === true) throw new UsageError('use --apply and --clear-plaintext in separate runs');
  const writing = flags.apply === true || flags['clear-plaintext'] === true;
  if (writing) assertWriteAllowed(flags, database);
  const hasher = new BcryptPasswordHasher({ cost: costFrom(flags) });

  console.log(`Target database: ${describeTarget(database)}`);
  const pool = createPool(database);
  const client = await pool.connect();
  try {
    await requireCredentialsMigration(client);
    printCounts(writing ? 'Before:' : 'Dry run (read-only, nothing changed):', await counts(client));
    if (!writing) return 0;
    const code = flags.apply === true ? await apply(client, hasher) : await clearPlaintext(client, hasher);
    printCounts('After:', await counts(client));
    return code;
  } finally {
    client.release();
    await pool.end();
  }
}

if (require.main === module) runCli(main);

module.exports = { main };
