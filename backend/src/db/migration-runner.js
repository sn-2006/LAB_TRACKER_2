'use strict';
// Versioned SQL migrations (FR-AD-01, change group [A]). In-house: no dependency.
//
// Files in backend/migrations/:   NNNN_name.up.sql  [+ NNNN_name.down.sql]
// Header directives (first lines):
//   -- migrate:irreversible   no down migration (e.g. the baseline)
//   -- migrate:manual         never applied implicitly: `up` stops before it unless `to` includes it;
//                             `up` with skipManual leaves it pending and applies the later ones (Phase 8)
// Bookkeeping: table schema_migrations(version, name, checksum, applied_at, applied_by, baseline).
// Safety:
//   - every migration runs in its own transaction with lock_timeout and statement_timeout
//   - a session advisory lock serialises concurrent runners
//   - the SHA-256 checksum of every applied file must still match (edited history is refused)
//   - `up` refuses a non-empty database that has not been baselined
//   - `baseline` records 0000 only if the live catalogue matches 0000_baseline.fingerprint.json
//   - read-only operations (status, plan, fingerprint) never create or change anything
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const MIGRATIONS_DIR = path.join(__dirname, '..', '..', 'migrations');
const FILE_RE = /^(\d{4})_([a-z0-9_]+)\.up\.sql$/;
const ADVISORY_LOCK_KEY = 74001234; // arbitrary constant shared by all runners of this project
// Fixed session limits for each migration transaction.
const SET_LOCK_TIMEOUT = "SET LOCAL lock_timeout = '5s'";
const SET_STATEMENT_TIMEOUT = "SET LOCAL statement_timeout = '60s'";
const BASELINE_VERSION = '0000';

class MigrationError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'MigrationError';
    this.code = code;
  }
}

function checksum(sql) {
  return crypto.createHash('sha256').update(sql.replace(/\r\n/g, '\n'), 'utf8').digest('hex');
}

function loadMigrations(dir = MIGRATIONS_DIR) {
  const files = fs.readdirSync(dir).filter((f) => FILE_RE.test(f)).sort();
  const seen = new Set();
  return files.map((file) => {
    const [, version, name] = FILE_RE.exec(file);
    if (seen.has(version)) throw new MigrationError('DUPLICATE_VERSION', `Duplicate migration version ${version}`);
    seen.add(version);
    const up = fs.readFileSync(path.join(dir, file), 'utf8');
    const downFile = path.join(dir, `${version}_${name}.down.sql`);
    const header = up.split(/\r?\n/).filter((l) => l.startsWith('--')).join('\n');
    return Object.freeze({
      version,
      name,
      up,
      down: fs.existsSync(downFile) ? fs.readFileSync(downFile, 'utf8') : null,
      checksum: checksum(up),
      irreversible: /--\s*migrate:irreversible/.test(header),
      manual: /--\s*migrate:manual/.test(header),
    });
  });
}

// --- catalogue fingerprint (tables, columns, constraints) of the public schema ---------------------

async function fingerprint(client) {
  const columns = await client.query(`
    SELECT c.relname AS table, a.attname AS column, format_type(a.atttypid, a.atttypmod) AS type,
           a.attnotnull AS not_null, pg_get_expr(d.adbin, d.adrelid) AS default
    FROM pg_attribute a
    JOIN pg_class c ON c.oid = a.attrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
    WHERE n.nspname = 'public' AND c.relkind = 'r' AND a.attnum > 0 AND NOT a.attisdropped
      AND c.relname <> 'schema_migrations'
    ORDER BY c.relname, a.attnum`);
  const constraints = await client.query(`
    SELECT cl.relname AS table, con.contype AS type, pg_get_constraintdef(con.oid) AS definition
    FROM pg_constraint con
    JOIN pg_class cl ON cl.oid = con.conrelid
    JOIN pg_namespace n ON n.oid = cl.relnamespace
    WHERE n.nspname = 'public' AND cl.relname <> 'schema_migrations' AND con.contype IN ('p', 'u', 'f', 'c')
    ORDER BY cl.relname, con.contype, pg_get_constraintdef(con.oid)`);
  return {
    columns: columns.rows.map((r) => ({ ...r })),
    constraints: constraints.rows.map((r) => ({ ...r })),
  };
}

function diffFingerprints(expected, actual) {
  const key = (o) => JSON.stringify(o);
  const diff = [];
  for (const part of ['columns', 'constraints']) {
    const exp = new Set(expected[part].map(key));
    const act = new Set(actual[part].map(key));
    for (const k of exp) if (!act.has(k)) diff.push(`missing ${part.slice(0, -1)}: ${k}`);
    for (const k of act) if (!exp.has(k)) diff.push(`unexpected ${part.slice(0, -1)}: ${k}`);
  }
  return diff;
}

// --- runner -------------------------------------------------------------------------------------

class MigrationRunner {
  #pool;
  #migrations;
  #dir;
  #log;

  constructor({ pool, dir = MIGRATIONS_DIR, log = () => {} }) {
    this.#pool = pool;
    this.#dir = dir;
    this.#migrations = loadMigrations(dir);
    this.#log = log;
  }

  get migrations() { return this.#migrations; }

  async #tableExists(client) {
    const r = await client.query("SELECT to_regclass('public.schema_migrations') IS NOT NULL AS exists");
    return r.rows[0].exists;
  }

  async #applied(client) {
    if (!(await this.#tableExists(client))) return [];
    const r = await client.query('SELECT version, name, checksum, applied_at, baseline FROM schema_migrations ORDER BY version');
    return r.rows;
  }

  async #userTableCount(client) {
    const r = await client.query(
      "SELECT count(*)::int AS n FROM pg_tables WHERE schemaname = 'public' AND tablename <> 'schema_migrations'");
    return r.rows[0].n;
  }

  // Applied history must be a prefix of the files, with unchanged checksums.
  #verifyHistory(applied) {
    const byVersion = new Map(this.#migrations.map((m) => [m.version, m]));
    for (const row of applied) {
      const m = byVersion.get(row.version);
      if (!m) throw new MigrationError('UNKNOWN_APPLIED', `Applied migration ${row.version} has no file in ${this.#dir}`);
      if (m.checksum !== row.checksum) {
        throw new MigrationError('CHECKSUM_MISMATCH', `Migration ${row.version}_${m.name} was modified after it was applied`);
      }
    }
    const appliedSet = new Set(applied.map((r) => r.version));
    const lastApplied = applied.length ? applied[applied.length - 1].version : null;
    for (const m of this.#migrations) {
      // A manual migration may stay pending below applied ones (Phase 8: 0003 runs last in the rollout).
      if (lastApplied && m.version < lastApplied && !appliedSet.has(m.version) && !m.manual) {
        throw new MigrationError('GAP', `Migration ${m.version} is pending but a later version is already applied`);
      }
    }
  }

  async #withLockedClient(fn) {
    const client = await this.#pool.connect();
    try {
      await client.query('SELECT pg_advisory_lock($1)', [ADVISORY_LOCK_KEY]);
      try {
        return await fn(client);
      } finally {
        await client.query('SELECT pg_advisory_unlock($1)', [ADVISORY_LOCK_KEY]);
      }
    } finally {
      client.release();
    }
  }

  async #ensureTable(client) {
    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version    TEXT PRIMARY KEY,
        name       TEXT NOT NULL,
        checksum   TEXT NOT NULL,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        applied_by TEXT NOT NULL DEFAULT current_user,
        baseline   BOOLEAN NOT NULL DEFAULT FALSE
      )`);
  }

  // Read-only.
  async status() {
    const client = await this.#pool.connect();
    try {
      const applied = await this.#applied(client);
      const rows = new Map(applied.map((r) => [r.version, r]));
      const list = this.#migrations.map((m) => {
        const row = rows.get(m.version);
        let state = 'pending';
        if (row) state = row.checksum !== m.checksum ? 'CHECKSUM MISMATCH' : row.baseline ? 'baseline' : 'applied';
        return { version: m.version, name: m.name, state, manual: m.manual, applied_at: row ? row.applied_at : null };
      });
      for (const row of applied) {
        if (!this.#migrations.some((m) => m.version === row.version)) list.push({ version: row.version, name: row.name, state: 'APPLIED BUT FILE MISSING' });
      }
      return { trackingTable: await this.#tableExists(client), userTables: await this.#userTableCount(client), migrations: list };
    } finally {
      client.release();
    }
  }

  // Read-only: what `up` would apply.
  async plan({ to, skipManual = false } = {}) {
    const client = await this.#pool.connect();
    try {
      const applied = await this.#applied(client);
      this.#verifyHistory(applied);
      return this.#pending(applied, to, skipManual);
    } finally {
      client.release();
    }
  }

  #pending(applied, to, skipManual = false) {
    const done = new Set(applied.map((r) => r.version));
    if (to !== undefined && !this.#migrations.some((m) => m.version === to)) {
      throw new MigrationError('UNKNOWN_TARGET', `No migration with version ${to}`);
    }
    const pending = [];
    for (const m of this.#migrations) {
      if (done.has(m.version)) continue;
      if (to !== undefined && m.version > to) break;
      // A manual migration is applied only when an explicit target includes it (--to). Without a target,
      // `up` stops before it, or with skipManual leaves it pending and continues (Phase 8 rollout order).
      // With skipManual it is applied only when `to` names it exactly.
      if (m.manual && to !== m.version) {
        if (skipManual) continue;
        if (to === undefined) break;
      }
      pending.push(m);
    }
    return pending;
  }

  async fingerprint() {
    const client = await this.#pool.connect();
    try { return await fingerprint(client); } finally { client.release(); }
  }

  // Records 0000 on an existing database whose catalogue matches the baseline fingerprint.
  async baseline({ expectedFingerprint }) {
    return this.#withLockedClient(async (client) => {
      const applied = await this.#applied(client);
      if (applied.length > 0) throw new MigrationError('ALREADY_TRACKED', 'Database already has migration history; baseline not needed');
      if ((await this.#userTableCount(client)) === 0) {
        throw new MigrationError('EMPTY_DATABASE', 'Database is empty: use `up` to create the schema instead of `baseline`');
      }
      const diff = diffFingerprints(expectedFingerprint, await fingerprint(client));
      if (diff.length > 0) {
        throw new MigrationError('FINGERPRINT_MISMATCH', `Live schema does not match the baseline:\n  ${diff.join('\n  ')}`);
      }
      const base = this.#migrations.find((m) => m.version === BASELINE_VERSION);
      await client.query('BEGIN');
      try {
        await this.#ensureTable(client);
        await client.query('INSERT INTO schema_migrations (version, name, checksum, baseline) VALUES ($1, $2, $3, TRUE)',
          [base.version, base.name, base.checksum]);
        await client.query('COMMIT');
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      }
      this.#log(`baseline recorded: ${base.version}_${base.name}`);
      return base.version;
    });
  }

  async up({ to, skipManual = false } = {}) {
    return this.#withLockedClient(async (client) => {
      const applied = await this.#applied(client);
      this.#verifyHistory(applied);
      if (applied.length === 0 && (await this.#userTableCount(client)) > 0) {
        throw new MigrationError('NOT_BASELINED', 'Database has tables but no migration history: run `baseline` first');
      }
      const pending = this.#pending(applied, to, skipManual);
      for (const m of pending) {
        await client.query('BEGIN');
        try {
          await client.query(SET_LOCK_TIMEOUT);
          await client.query(SET_STATEMENT_TIMEOUT);
          await this.#ensureTable(client);
          await client.query(m.up);
          await client.query('INSERT INTO schema_migrations (version, name, checksum) VALUES ($1, $2, $3)', [m.version, m.name, m.checksum]);
          await client.query('COMMIT');
        } catch (error) {
          await client.query('ROLLBACK');
          throw new MigrationError('MIGRATION_FAILED', `Migration ${m.version}_${m.name} failed and was rolled back: ${error.message}`);
        }
        this.#log(`applied: ${m.version}_${m.name}`);
      }
      return pending.map((m) => m.version);
    });
  }

  // Reverts the most recent `steps` migrations.
  async down({ steps = 1 } = {}) {
    return this.#withLockedClient(async (client) => {
      const applied = await this.#applied(client);
      this.#verifyHistory(applied);
      const reverted = [];
      // Most recently applied first (a manual migration applied last is reverted first).
      const chronological = [...applied].sort((a, b) => (new Date(a.applied_at) - new Date(b.applied_at)) || a.version.localeCompare(b.version));
      for (const row of chronological.slice(-steps).reverse()) {
        const m = this.#migrations.find((x) => x.version === row.version);
        if (row.baseline || m.irreversible || !m.down) {
          throw new MigrationError('IRREVERSIBLE', `Migration ${m.version}_${m.name} cannot be reverted`);
        }
        await client.query('BEGIN');
        try {
          await client.query(SET_LOCK_TIMEOUT);
          await client.query(SET_STATEMENT_TIMEOUT);
          await client.query(m.down);
          await client.query('DELETE FROM schema_migrations WHERE version = $1', [m.version]);
          await client.query('COMMIT');
        } catch (error) {
          await client.query('ROLLBACK');
          throw new MigrationError('MIGRATION_FAILED', `Reverting ${m.version}_${m.name} failed and was rolled back: ${error.message}`);
        }
        this.#log(`reverted: ${m.version}_${m.name}`);
        reverted.push(m.version);
      }
      return reverted;
    });
  }
}

module.exports = {
  MigrationRunner, MigrationError, loadMigrations, fingerprint, diffFingerprints, checksum,
  MIGRATIONS_DIR, BASELINE_VERSION,
};
