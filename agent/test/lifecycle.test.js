'use strict';
// MonitoringAgent lifecycle (stm-agent-lifecycle) against a stub backend with a fake shell: a Node process
// that writes Bash-format hook records to $LAB_CMD_SPOOL. Short timings; real queue, monitors and delivery.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { startStubBackend } = require('../test-support/stub-backend');
const { MonitoringAgent } = require('../src/lifecycle');
const { AgentConfig } = require('../src/config');
const { ApiClient } = require('../src/api-client');
const { ScriptedIO } = require('../src/terminal-io');
const { BashShellAdapter } = require('../src/shell');
const { EXIT } = require('../src/constants');

const TIMING = { heartbeatMs: 40, fileScanMs: 60, watchDebounceMs: 20, commandPollMs: 20, deliveryIdleMs: 15, retryMinMs: 20, retryMaxMs: 80,
  shutdownFlushMs: 1500, shellTerminationGraceMs: 150, requestTimeoutMs: 1000 };

// Fake shell: writes the given commands as hook records, then waits `lingerMs` (or until killed) and exits.
class FakeShellAdapter extends BashShellAdapter {
  constructor(commands, { lingerMs = 200, delayMs = 50 } = {}) { super({ executable: process.execPath }); this.commands = commands; this.lingerMs = lingerMs; this.delayMs = delayMs; }
  buildLaunchSpec(workspace, spoolPath) {
    const script = `
      const fs = require('fs'); const b = (s) => Buffer.from(s).toString('base64');
      const cmds = ${JSON.stringify(this.commands)}; let id = 1;
      const write = () => { const c = cmds.shift(); if (c === undefined) return setTimeout(() => process.exit(0), ${this.lingerMs});
        fs.appendFileSync(process.env.LAB_CMD_SPOOL, [Date.now(), 0, id++, b(process.cwd()), b(c)].join('\\t') + '\\n'); setTimeout(write, ${this.delayMs}); };
      setTimeout(write, ${this.delayMs});`;
    return { command: process.execPath, args: ['-e', script], cwd: workspace, env: { ...process.env, LAB_CMD_SPOOL: spoolPath }, stdio: 'ignore' };
  }
}

async function setup({ commands = [], answers = ['', 'fictional-pw'], shell = {}, prepare } = {}) {
  const stub = await startStubBackend();
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'labagent-life-'));
  const ws = path.join(root, 'ws');
  fs.mkdirSync(ws);
  fs.writeFileSync(path.join(ws, 'existing.c'), 'int main(){}');
  if (prepare) prepare(stub);
  const config = AgentConfig.fromEnvAndArgs({ argv: ['--backend', stub.url, '--workspace', ws, '--data-dir', path.join(root, 'data')], env: {}, username: 'alice' });
  const io = new ScriptedIO(answers);
  const signals = { on() {}, removeListener() {} };
  const make = (cmds = commands, opts = shell) => new MonitoringAgent({ config, io, apiClient: new ApiClient({ baseUrl: stub.url, timeoutMs: 1000 }), timing: TIMING,
    signals, shellAdapter: new FakeShellAdapter(cmds, opts) });
  const cleanup = async () => { await stub.close(); fs.rmSync(root, { recursive: true, force: true }); };
  return { stub, root, ws, io, make, cleanup, dataDir: path.join(root, 'data') };
}
const types = (events) => events.map((e) => e.type);

test('normal session: notice, baseline, commands (redacted), file change, agent.stopped, logout, exit 0', async () => {
  const s = await setup({ commands: ['gcc existing.c', 'mysql -u root -psecret db', 'touch new.txt'], shell: { lingerMs: 300 } });
  try {
    const agent = s.make();
    const run = agent.run();
    setTimeout(() => fs.writeFileSync(path.join(s.ws, 'new.txt'), 'x'), 150);
    assert.equal(await run, EXIT.OK);
    const ev = s.stub.events();
    assert.equal(types(ev)[0], 'agent.started');
    assert.ok(types(ev).includes('file.baseline'));
    assert.ok(ev.some((e) => e.type === 'file.created' && e.data.path === 'new.txt'));
    const cmds = ev.filter((e) => e.type === 'command.executed');
    assert.deepEqual(cmds.map((e) => e.data.command), ['gcc existing.c', 'mysql -u root -p*** db', 'touch new.txt']);
    assert.deepEqual([cmds[1].data.redacted, cmds[0].data.cwd], [true, '.']);
    assert.equal(types(ev).at(-1), 'agent.stopped');
    assert.equal(s.stub.logouts, 1);
    assert.match(s.io.text, /Lab monitoring is ON/);
    assert.match(s.io.text, /not their contents/);
    // Privacy: no file content, no password in any request except login, nothing secret on disk.
    assert.ok(!JSON.stringify(ev).includes('int main'), 'file content never sent');
    const nonLogin = s.stub.requests.filter((r) => r.url !== '/api/agent/login');
    assert.ok(!JSON.stringify(nonLogin).includes('fictional-pw'));
    const onDisk = fs.readdirSync(s.dataDir, { recursive: true }).filter((f) => fs.statSync(path.join(s.dataDir, f)).isFile())
      .map((f) => fs.readFileSync(path.join(s.dataDir, f), 'utf8')).join('\n');
    assert.ok(!onDisk.includes('fictional-pw') && !onDisk.includes('.sig'), 'no password or token on disk');
    const seqs = ev.map((e) => e.seq);
    assert.deepEqual(seqs, [...seqs].sort((a, b) => a - b), 'seq increasing');
  } finally { await s.cleanup(); }
});

test('no active lab: message with the next start and exit 3; wrong password x3: exit 4', async () => {
  const a = await setup({ prepare: (stub) => { stub.labActive = false; } });
  try {
    assert.equal(await a.make().run(), EXIT.NO_ACTIVE_LAB);
    assert.match(a.io.text, /next one starts/);
  } finally { await a.cleanup(); }
  const b = await setup({ answers: ['alice', 'x', 'alice', 'y', 'alice', 'z'] });
  try {
    assert.equal(await b.make().run(), EXIT.LOGIN_FAILED);
    assert.equal(b.stub.events().length, 0);
  } finally { await b.cleanup(); }
});

test('backend unreachable: exit 2 without asking for credentials', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'labagent-life-'));
  try {
    const config = AgentConfig.fromEnvAndArgs({ argv: ['--backend', 'http://127.0.0.1:9', '--workspace', path.join(root, 'ws'), '--data-dir', path.join(root, 'd')], env: {}, username: 'a' });
    const io = new ScriptedIO([]);
    const code = await new MonitoringAgent({ config, io, apiClient: new ApiClient({ baseUrl: config.backendUrl, timeoutMs: 500 }), timing: TIMING, signals: { on() {}, removeListener() {} } }).run();
    assert.equal(code, EXIT.BACKEND_UNREACHABLE);
    assert.equal(io.hiddenPrompts, 0);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('ending warns once; ended terminates the shell after the grace period; no logout', async () => {
  const s = await setup({ commands: ['ls'], shell: { lingerMs: 60_000 } });
  try {
    const agent = s.make();
    const run = agent.run();
    setTimeout(() => { s.stub.state = 'ending'; }, 150);
    setTimeout(() => { s.stub.state = 'ended'; }, 400);
    const t0 = Date.now();
    assert.equal(await run, EXIT.OK);
    assert.ok(Date.now() - t0 < 5000, 'shell killed, not waited for 60 s');
    assert.equal((s.io.text.match(/Save your work/g) || []).length, 1);
    assert.match(s.io.text, /terminal closes in/);
    assert.equal(s.stub.logouts, 0);
    assert.ok(types(s.stub.events()).includes('agent.stopped'));
  } finally { await s.cleanup(); }
});

test('network outage: OFFLINE, capture continues, events delivered once after recovery', async () => {
  const s = await setup({ commands: ['echo during-outage-1', 'echo during-outage-2'], shell: { lingerMs: 700, delayMs: 150 } });
  try {
    const agent = s.make();
    s.stub.failStatus = 503;
    s.stub.failEvents = 503;
    const run = agent.run();
    await new Promise((r) => setTimeout(r, 450));
    assert.equal(agent.state, 'OFFLINE');
    assert.equal(s.stub.events().filter((e) => e.type === 'command.executed').length, 0, 'nothing delivered while down');
    s.stub.failStatus = null;
    s.stub.failEvents = null;
    assert.equal(await run, EXIT.OK);
    const cmds = s.stub.events().filter((e) => e.type === 'command.executed').map((e) => e.data.command);
    assert.deepEqual(cmds, ['echo during-outage-1', 'echo during-outage-2']);
    assert.match(s.io.text, /Connection to the teacher laptop lost/);
    assert.match(s.io.text, /restored/);
    const posted = s.stub.requests.filter((r) => r.url === '/api/agent/events').flatMap((r) => r.body.events.map((e) => e.event_id));
    assert.equal(new Set(posted).size, s.stub.received.size, 'server stored each event once');
  } finally { await s.cleanup(); }
});

test('revoked (superseded) while events are undeliverable: exit 5, events kept; the next run delivers them', async () => {
  const s = await setup({ commands: ['echo before-revoke'], shell: { lingerMs: 60_000 }, answers: ['', 'fictional-pw', '', 'fictional-pw'] });
  try {
    s.stub.failEvents = 503;
    const first = s.make();
    const run = first.run();
    await new Promise((r) => setTimeout(r, 300));
    s.stub.revoke = 'superseded';
    assert.equal(await run, EXIT.REVOKED);
    assert.match(s.io.text, /logged in again elsewhere/);
    assert.match(s.io.text, /kept on this computer/);
    assert.equal(s.stub.received.size, 0);

    s.stub.failEvents = null;
    const second = s.make([], { lingerMs: 200 });
    assert.equal(await second.run(), EXIT.OK);
    assert.match(s.io.text, /from an earlier run will be sent now/);
    const cmds = s.stub.events().filter((e) => e.type === 'command.executed').map((e) => e.data.command);
    assert.deepEqual(cmds, ['echo before-revoke'], 'recovered from the local queue');
    const baselines = s.stub.events().filter((e) => e.type === 'file.baseline').length;
    assert.equal(baselines, 1, 'restart within the participation: files not re-reported');
  } finally { await s.cleanup(); }
});
