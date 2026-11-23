#!/usr/bin/env node
'use strict';
// Lab Assistant accounts (Phase 9C). Run from backend/:
//   npm run manage-lab-assistant -- list   --database <name>
//   npm run manage-lab-assistant -- create --login-id <id> --name "<name>" --lab-id <n> [--email <e>] --database <name> --yes
//   npm run manage-lab-assistant -- assign --login-id <id> --lab-id <n> --database <name> --yes
//   npm run manage-lab-assistant -- deactivate|activate --login-id <id> --database <name> --yes
// Then set the password: npm run set-password -- --role lab_assistant --login-id <id> --database <name> --yes
// Rules (migration 0012): an assistant belongs to exactly one laboratory; a laboratory has at most one ACTIVE
// assistant. Non-"_test" databases additionally require --backup-verified. Nothing secret is printed.
const {
  UsageError, parseArgs, requireDatabase, assertWriteAllowed, createPool, describeTarget, runCli,
} = require('../src/db/cli-support');

const LOGIN_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const COMMANDS = ['list', 'create', 'assign', 'deactivate', 'activate'];

const loginId = (flags) => {
  if (typeof flags['login-id'] !== 'string' || !LOGIN_ID.test(flags['login-id'])) {
    throw new UsageError('--login-id <id> is required (letters, digits, ".", "_", "-"; at most 64)');
  }
  return flags['login-id'];
};
const labId = (flags) => {
  if (typeof flags['lab-id'] !== 'string' || !/^[1-9]\d{0,8}$/.test(flags['lab-id'])) throw new UsageError('--lab-id <number> is required');
  return Number(flags['lab-id']);
};

function explain(error) {
  if (error && error.code === '23505') {
    return /one_active_per_lab/.test(error.constraint || '') ? 'This laboratory already has an active Lab Assistant.' : 'This login ID or email is already used.';
  }
  if (error && error.code === '23503') return 'No laboratory with that --lab-id.';
  if (error && error.code === '23514') return 'Invalid value (login ID format or name length).';
  return null;
}

async function main(argv) {
  const { positional, flags } = parseArgs(argv);
  const command = positional[0];
  if (!COMMANDS.includes(command)) throw new UsageError(`command must be one of: ${COMMANDS.join(', ')}`);
  const database = requireDatabase(flags);
  let args;
  if (command === 'create') {
    if (typeof flags.name !== 'string' || flags.name.trim().length === 0 || flags.name.length > 100) throw new UsageError('--name "<name>" is required (at most 100 characters)');
    if (flags.email !== undefined && (typeof flags.email !== 'string' || flags.email.length > 254 || !flags.email.includes('@'))) throw new UsageError('--email must be an email address');
    args = [loginId(flags), flags.name.trim(), flags.email || null, labId(flags)];
  } else if (command === 'assign') args = [loginId(flags), labId(flags)];
  else if (command !== 'list') args = [loginId(flags)];
  if (command !== 'list') assertWriteAllowed(flags, database);

  console.log(`Target database: ${describeTarget(database)}`);
  const pool = createPool(database);
  try {
    if (command === 'list') {
      const r = await pool.query(`SELECT a.login_id, a.name, a.lab_id, l.lab_name, a.is_active, (a.password_hash IS NOT NULL) AS has_password
        FROM lab_assistants a LEFT JOIN lab_sessions l ON l.lab_id = a.lab_id ORDER BY a.is_active DESC, lower(a.login_id)`);
      if (r.rowCount === 0) console.log('No Lab Assistants.');
      for (const a of r.rows) {
        console.log(`${a.login_id}  ${a.name}  laboratory ${a.lab_id} (${a.lab_name || '?'})  ${a.is_active ? 'active' : 'inactive'}  ${a.has_password ? 'password set' : 'NO PASSWORD (run set-password)'}`);
      }
      return 0;
    }
    let r;
    try {
      if (command === 'create') {
        r = await pool.query('INSERT INTO lab_assistants (login_id, name, email, lab_id) VALUES ($1, $2, $3, $4) RETURNING assistant_id', args);
      } else if (command === 'assign') {
        r = await pool.query('UPDATE lab_assistants SET lab_id = $2 WHERE lower(login_id) = lower($1) RETURNING assistant_id', args);
      } else {
        r = await pool.query('UPDATE lab_assistants SET is_active = $2 WHERE lower(login_id) = lower($1) RETURNING assistant_id', [args[0], command === 'activate']);
      }
    } catch (error) {
      const msg = explain(error);
      if (msg) { console.error(`Refused: ${msg}`); return 1; }
      throw error;
    }
    if (r.rowCount !== 1) { console.error('No Lab Assistant with that login ID.'); return 1; }
    const done = { create: 'created', assign: 'assigned', deactivate: 'deactivated', activate: 'activated' }[command];
    console.log(`Lab Assistant ${done}.`);
    if (command === 'create') console.log('Next: set the password with npm run set-password -- --role lab_assistant --login-id <id> --database <name> --yes');
    return 0;
  } finally {
    await pool.end();
  }
}

if (require.main === module) runCli(main);

module.exports = { main };
