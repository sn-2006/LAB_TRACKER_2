'use strict';
const { LATEST_MIGRATION } = require('../../test-support/test-database');
// Phase 7 end-to-end: the REAL agent (agent/src, MonitoringAgent with queue, monitors, delivery, heartbeat)
// against the REAL backend (createApp + pg pool) on the TEST database, both on 127.0.0.1. The student's
// shell is replaced by a Node process writing Bash-format hook records (the real hooks are tested in
// agent/test/command-capture.test.js). Skipped unless LAB_TRACKER_TEST_DATABASE is set (npm run test:db).
const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { once } = require('events');
const bcrypt = require('bcryptjs');
const { integrationDatabase, poolFor, resetSchema } = require('../../test-support/test-database');
const { MigrationRunner } = require('../../src/db/migration-runner');
const { createApp } = require('../../src/app');
const { parseConfig } = require('../../src/config');

const AGENT = path.join(__dirname, '..', '..', '..', 'agent', 'src');
const { MonitoringAgent } = require(path.join(AGENT, 'lifecycle'));
const { AgentConfig } = require(path.join(AGENT, 'config'));
const { ApiClient } = require(path.join(AGENT, 'api-client'));
const { ScriptedIO } = require(path.join(AGENT, 'terminal-io'));
const { BashShellAdapter } = require(path.join(AGENT, 'shell'));

const DB = integrationDatabase();
const SECRET = 'agente2esecretvalueabcdefghijklmnopqrstuvwxyz0123';
const PASSWORD = 'fictional-agent-pw';
const TIMING = { heartbeatMs: 50, fileScanMs: 80, watchDebounceMs: 20, commandPollMs: 20, deliveryIdleMs: 15, retryMinMs: 20, retryMaxMs: 100,
  shutdownFlushMs: 3000, shellTerminationGraceMs: 150, requestTimeoutMs: 2000 };

class ScriptedShell extends BashShellAdapter {
  constructor(commands) { super({ executable: process.execPath }); this.commands = commands; }
  buildLaunchSpec(workspace, spoolPath) {
    const script = `const fs=require('fs');const b=(s)=>Buffer.from(s).toString('base64');let id=1;
      for (const c of ${JSON.stringify(this.commands)}) fs.appendFileSync(process.env.LAB_CMD_SPOOL,[Date.now(),0,id++,b(process.cwd()),b(c)].join('\\t')+'\\n');
      setTimeout(()=>process.exit(0),400);`;
    return { command: process.execPath, args: ['-e', script], cwd: workspace, env: { ...process.env, LAB_CMD_SPOOL: spoolPath }, stdio: 'ignore' };
  }
}

describe('agent end-to-end (agent + backend + PostgreSQL)', { skip: !DB && 'set LAB_TRACKER_TEST_DATABASE (npm run test:db)' }, () => {
  let pool;
  let server;
  let base;
  let root;
  const q = async (sql, p) => (await pool.query(sql, p)).rows;
  const silent = { info() {}, warn() {}, error() {} };

  before(async () => {
    pool = poolFor(DB);
    await resetSchema(pool, DB);
    await new MigrationRunner({ pool }).up({ to: LATEST_MIGRATION });
    await pool.query("INSERT INTO lab_sessions (lab_id, lab_name) VALUES (1, 'OS Lab')");
    await pool.query("INSERT INTO students (usn, name, login_id, password_hash) VALUES ('1XX24CS001', 'Alice', 'alice', $1)", [await bcrypt.hash(PASSWORD, 10)]);
    await pool.query("INSERT INTO active_lab_sessions (lab_id, start_time, end_time) VALUES (1, NOW() - INTERVAL '10 minutes', NOW() + INTERVAL '60 minutes')");
    const config = { ...parseConfig({ JWT_SECRET: SECRET, HOST: '127.0.0.1', ACCESS_LOG: 'false' }), sessionsDir: os.tmpdir() };
    server = createApp({ pool, config, logger: silent }).listen(0, '127.0.0.1');
    await once(server, 'listening');
    base = `http://127.0.0.1:${server.address().port}`;
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'labagent-e2e-'));
    fs.mkdirSync(path.join(root, 'ws', 'src'), { recursive: true });
    fs.writeFileSync(path.join(root, 'ws', 'src', 'main.c'), 'int main(void) { return 0; } /* private text */');
  });
  after(async () => {
    if (server) { server.closeAllConnections(); await new Promise((r) => server.close(r)); }
    if (root) fs.rmSync(root, { recursive: true, force: true });
    await resetSchema(pool, DB);
    await pool.end();
  });

  const runAgent = (commands) => {
    const config = AgentConfig.fromEnvAndArgs({ argv: ['--backend', base, '--workspace', path.join(root, 'ws'), '--data-dir', path.join(root, 'data')], env: {}, username: 'alice' });
    return new MonitoringAgent({ config, io: new ScriptedIO(['', PASSWORD]), apiClient: new ApiClient({ baseUrl: base, timeoutMs: 2000 }), timing: TIMING,
      signals: { on() {}, removeListener() {} }, shellAdapter: new ScriptedShell(commands) }).run();
  };

  test('a session is captured, delivered and stored; a restart does not duplicate anything', async () => {
    assert.equal(await runAgent(['gcc src/main.c -o main', 'export DB_PASSWORD=hunter2', 'cd src']), 0);

    const cmds = await q("SELECT command, cwd, redacted, shell, participation_id, student_lab_id FROM activity_logs WHERE event_type = 'command.executed' ORDER BY seq");
    assert.deepEqual(cmds.map((c) => c.command), ['gcc src/main.c -o main', 'export DB_PASSWORD=***', 'cd src']);
    assert.deepEqual(cmds.map((c) => c.redacted), [false, true, false]);
    assert.ok(cmds.every((c) => c.shell === 'bash' && c.cwd === '.'));
    const agentEvents = (await q("SELECT event_type FROM activity_logs WHERE event_type LIKE 'agent.%' ORDER BY seq")).map((r) => r.event_type);
    assert.deepEqual(agentEvents, ['agent.started', 'agent.stopped']);
    const files = await q('SELECT event_type, relative_path, size_bytes, hash, content FROM file_snapshots');
    assert.deepEqual(files.map((f) => [f.event_type, f.relative_path]), [['file.baseline', 'src/main.c']]);
    assert.equal(files[0].content, null, 'no file content stored');
    assert.equal(files[0].hash.length, 64);
    assert.equal((await q("SELECT count(*)::int AS n FROM activity_logs WHERE command LIKE '%hunter2%'"))[0].n, 0, 'secret never stored');
    const [conn] = await q('SELECT close_reason, logout_time FROM student_lab_sessions ORDER BY student_lab_id DESC LIMIT 1');
    assert.equal(conn.close_reason, 'STUDENT_EXIT');
    assert.ok(cmds.every((c) => c.participation_id === cmds[0].participation_id));

    // Restart (agent started again in the same lab): participation resumed, no second baseline, no duplicates.
    fs.writeFileSync(path.join(root, 'ws', 'notes.txt'), 'new file');
    assert.equal(await runAgent(['ls']), 0);
    const files2 = await q('SELECT event_type, relative_path FROM file_snapshots ORDER BY occurred_at');
    assert.deepEqual(files2.map((f) => `${f.event_type}:${f.relative_path}`), ['file.baseline:src/main.c', 'file.created:notes.txt']);
    const parts = await q('SELECT count(*)::int AS n FROM lab_participations');
    assert.equal(parts[0].n, 1);
    const conns = await q('SELECT count(*)::int AS n FROM student_lab_sessions');
    assert.equal(conns[0].n, 2);
    const ids = await q('SELECT event_id FROM activity_logs UNION ALL SELECT event_id FROM file_snapshots');
    assert.equal(new Set(ids.map((r) => r.event_id)).size, ids.length, 'every event stored once');
    assert.equal((await q("SELECT count(*)::int AS n FROM activity_logs WHERE event_type = 'command.executed'"))[0].n, 4);
  });
});
