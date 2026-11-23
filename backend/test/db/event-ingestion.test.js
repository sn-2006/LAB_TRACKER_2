'use strict';
const { LATEST_MIGRATION } = require('../../test-support/test-database');
// Phase 7: event ingestion against real PostgreSQL (TEST database) through the real HTTP app.
// Stored columns, idempotency (re-send, in-batch, cross-table), window, token binding, revoked connection.
// Skipped unless LAB_TRACKER_TEST_DATABASE is set (npm run test:db).
const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const os = require('os');
const { once } = require('events');
const bcrypt = require('bcryptjs');
const { integrationDatabase, poolFor, resetSchema } = require('../../test-support/test-database');
const { MigrationRunner } = require('../../src/db/migration-runner');
const { createApp } = require('../../src/app');
const { parseConfig } = require('../../src/config');

const DB = integrationDatabase();
const SECRET = 'ingesttestsecretvalueabcdefghijklmnopqrstuvwxyz01';
const PASSWORD = 'fictional-agent-pw';

describe('event ingestion (PostgreSQL + HTTP)', { skip: !DB && 'set LAB_TRACKER_TEST_DATABASE (npm run test:db)' }, () => {
  let pool;
  let server;
  let base;
  const silent = { info() {}, warn() {}, error() {} };
  const q = async (sql, p) => (await pool.query(sql, p)).rows;
  const post = async (path, body, token) => {
    const res = await fetch(base + path, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) });
    const text = await res.text();
    return { status: res.status, json: text ? JSON.parse(text) : null };
  };
  const login = (login_id) => post('/api/agent/login', { login_id, password: PASSWORD });
  const now = () => new Date().toISOString();
  const cmd = (extra = {}, data = {}) => ({ event_id: crypto.randomUUID(), type: 'command.executed', seq: 1, occurred_at: now(), agent_clock_raw: now(),
    data: { command: 'gcc main.c -o main', cwd: 'src', exit_code: 1, shell: 'bash', history_id: 7, redacted: false, ...data }, ...extra });
  const file = (type, data = {}) => ({ event_id: crypto.randomUUID(), type, seq: 2, occurred_at: now(),
    data: { path: 'src/main.c', size: 42, sha256: 'c'.repeat(64), binary: false, ...data } });

  before(async () => {
    pool = poolFor(DB);
    await resetSchema(pool, DB);
    await new MigrationRunner({ pool }).up({ to: LATEST_MIGRATION });
    const hash = await bcrypt.hash(PASSWORD, 10);
    await pool.query("INSERT INTO lab_sessions (lab_id, lab_name) VALUES (1, 'OS Lab')");
    await pool.query("INSERT INTO students (usn, name, login_id, password_hash) VALUES ('1XX24CS001', 'Alice', 'alice', $1), ('1XX24CS002', 'Bob', 'bob', $1)", [hash]);
    await pool.query("INSERT INTO active_lab_sessions (lab_id, start_time, end_time) VALUES (1, NOW() - INTERVAL '10 minutes', NOW() + INTERVAL '60 minutes')");
    const config = { ...parseConfig({ JWT_SECRET: SECRET, HOST: '127.0.0.1', ACCESS_LOG: 'false' }), sessionsDir: os.tmpdir() };
    server = createApp({ pool, config, logger: silent }).listen(0, '127.0.0.1');
    await once(server, 'listening');
    base = `http://127.0.0.1:${server.address().port}`;
  });
  after(async () => {
    if (server) { server.closeAllConnections(); await new Promise((r) => server.close(r)); }
    await resetSchema(pool, DB);
    await pool.end();
  });

  test('command, file and agent events are stored with the token binding; file content stays NULL', async () => {
    const a = (await login('alice')).json;
    const c = cmd({}, { command: `echo "it's \\$HOME" 'été ✓'` });
    const f = file('file.modified');
    const d = file('file.deleted', { size: undefined, sha256: undefined, last_sha256: 'd'.repeat(64), path: 'old.txt' });
    const s = { event_id: crypto.randomUUID(), type: 'agent.started', seq: 0, occurred_at: now(), data: { reason: 'login', platform: 'linux', agent_version: '0.1.0' } };
    const r = await post('/api/agent/events', { events: [c, f, d, s] }, a.token);
    assert.equal(r.status, 200);
    assert.deepEqual(r.json, { accepted: [c.event_id, f.event_id, d.event_id, s.event_id], duplicate: [], rejected: [] });

    const [row] = await q('SELECT * FROM activity_logs WHERE event_id = $1', [c.event_id]);
    assert.deepEqual([row.command, row.cwd, row.exit_code, row.shell, row.history_id, row.redacted, row.event_type],
      [c.data.command, 'src', 1, 'bash', 7, false, 'command.executed']);
    assert.deepEqual([row.student_lab_id, row.participation_id], [a.connection_id, a.participation_id]);
    assert.equal(row.occurred_at.toISOString(), new Date(c.occurred_at).toISOString());
    assert.ok(row.received_at instanceof Date);
    const [fr] = await q('SELECT * FROM file_snapshots WHERE event_id = $1', [f.event_id]);
    assert.deepEqual([fr.relative_path, fr.file_name, fr.size_bytes, fr.hash, fr.is_binary, fr.content, fr.event_type],
      ['src/main.c', 'main.c', '42', 'c'.repeat(64), false, null, 'file.modified']);
    const [dr] = await q('SELECT hash, size_bytes FROM file_snapshots WHERE event_id = $1', [d.event_id]);
    assert.deepEqual([dr.hash, dr.size_bytes], ['d'.repeat(64), null]);
    const [sr] = await q('SELECT detail, command FROM activity_logs WHERE event_id = $1', [s.event_id]);
    assert.deepEqual([JSON.parse(sr.detail), sr.command], [{ reason: 'login', platform: 'linux', agent_version: '0.1.0' }, null]);
  });

  test('re-sending a batch stores nothing new and reports every event as duplicate', async () => {
    const a = (await login('alice')).json;
    const batch = [cmd(), file('file.created')];
    assert.equal((await post('/api/agent/events', { events: batch }, a.token)).json.accepted.length, 2);
    const again = await post('/api/agent/events', { events: batch }, a.token);
    assert.deepEqual(again.json, { accepted: [], duplicate: batch.map((e) => e.event_id), rejected: [] });
    const n = await q('SELECT (SELECT count(*) FROM activity_logs WHERE event_id = $1)::int AS a, (SELECT count(*) FROM file_snapshots WHERE event_id = $2)::int AS f', [batch[0].event_id, batch[1].event_id]);
    assert.deepEqual(n[0], { a: 1, f: 1 });
  });

  test('the same id twice in one batch, and an id reused across tables, are duplicates', async () => {
    const a = (await login('alice')).json;
    const e = cmd();
    const r = await post('/api/agent/events', { events: [e, e] }, a.token);
    assert.deepEqual([r.json.accepted, r.json.duplicate], [[e.event_id], [e.event_id]]);
    const cross = { ...file('file.created'), event_id: e.event_id };
    const r2 = await post('/api/agent/events', { events: [cross] }, a.token);
    assert.deepEqual(r2.json.duplicate, [e.event_id]);
    assert.equal((await q('SELECT count(*)::int AS n FROM file_snapshots WHERE event_id = $1', [e.event_id]))[0].n, 0);
  });

  test('events outside [participation start - 60 s, lab end + 60 s] are rejected OUT_OF_WINDOW and not stored', async () => {
    const a = (await login('alice')).json;
    const early = cmd({ occurred_at: new Date(Date.now() - 3 * 3600000).toISOString() });
    const late = cmd({ occurred_at: new Date(Date.now() + 2 * 3600000).toISOString() });
    const r = await post('/api/agent/events', { events: [early, late] }, a.token);
    assert.deepEqual(r.json.rejected.map((x) => x.reason), ['OUT_OF_WINDOW', 'OUT_OF_WINDOW']);
    assert.equal((await q('SELECT count(*)::int AS n FROM activity_logs WHERE event_id = ANY($1::uuid[])', [[early.event_id, late.event_id]]))[0].n, 0);
  });

  test('events captured before a reconnection are accepted on the new connection (same participation)', async () => {
    const first = (await login('bob')).json;
    const before = cmd({ occurred_at: now() });
    const second = (await login('bob')).json;   // supersedes the first connection
    assert.equal((await post('/api/agent/events', { events: [cmd()] }, first.token)).status, 401, 'old token revoked');
    const r = await post('/api/agent/events', { events: [before] }, second.token);
    assert.deepEqual(r.json.accepted, [before.event_id]);
    const [row] = await q('SELECT participation_id, student_lab_id FROM activity_logs WHERE event_id = $1', [before.event_id]);
    assert.deepEqual([row.participation_id, row.student_lab_id], [second.participation_id, second.connection_id]);
  });

  test('body fields cannot redirect events to another student', async () => {
    const alice = (await login('alice')).json;
    const bob = (await login('bob')).json;
    const forged = cmd({ participation_id: bob.participation_id, connection_id: bob.connection_id, usn: '1XX24CS002' });
    await post('/api/agent/events', { events: [forged] }, alice.token);
    const [row] = await q('SELECT participation_id FROM activity_logs WHERE event_id = $1', [forged.event_id]);
    assert.equal(row.participation_id, alice.participation_id);
  });

  test('mixed batch: valid ones stored, invalid ones rejected with reasons', async () => {
    const a = (await login('alice')).json;
    const good = cmd();
    const outside = file('file.created', { path: '../../etc/passwd' });
    const withContent = file('file.created', { content: 'secret file text' });
    const unknown = { ...cmd(), type: 'screen.captured' };
    const r = await post('/api/agent/events', { events: [good, outside, withContent, unknown] }, a.token);
    assert.deepEqual(r.json.accepted, [good.event_id]);
    assert.deepEqual(r.json.rejected.map((x) => x.reason), ['PATH_OUTSIDE_WORKSPACE', 'MALFORMED', 'UNKNOWN_TYPE']);
    assert.equal((await q("SELECT count(*)::int AS n FROM file_snapshots WHERE content IS NOT NULL"))[0].n, 0);
  });
});
