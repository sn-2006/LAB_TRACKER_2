'use strict';
// Locating and running the PostgreSQL client programs (pg_dump, pg_restore) for the backup and
// rehearsal tools. Credentials are passed only through the child environment (PGPASSWORD from
// backend/.env), never on the command line and never printed.
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const EXE = process.platform === 'win32' ? '.exe' : '';

function findPgBinary(name) {
  const candidates = [];
  if (process.env.PG_BIN) candidates.push(path.join(process.env.PG_BIN, name + EXE));
  for (const dir of (process.env.PATH || '').split(path.delimiter)) if (dir) candidates.push(path.join(dir, name + EXE));
  if (process.platform === 'win32') {
    const root = 'C:\\Program Files\\PostgreSQL';
    if (fs.existsSync(root)) {
      for (const v of fs.readdirSync(root).sort((a, b) => Number(b) - Number(a))) candidates.push(path.join(root, v, 'bin', name + EXE));
    }
  }
  const found = candidates.find((p) => fs.existsSync(p));
  if (!found) throw new Error(`${name} not found: add PostgreSQL's bin directory to PATH or set PG_BIN`);
  return found;
}

// Runs a PostgreSQL client program; throws with its stderr (which never contains the password).
function runPg(name, args, { env = process.env } = {}) {
  const r = spawnSync(findPgBinary(name), args, { env, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (r.error) throw r.error;
  if (r.status !== 0) throw new Error(`${name} failed (exit ${r.status}): ${(r.stderr || '').trim().split('\n').slice(-3).join(' | ')}`);
  return r.stdout;
}

module.exports = { findPgBinary, runPg };
