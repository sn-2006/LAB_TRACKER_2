'use strict';
// Load test (Phase 8.6; named load-generator.js so that `node --test` never runs it) for NFR-PERF-03/04/05 against an approved TEST database. Never touches lab_tracker.
//
//   npm run test:load                         60 agents, 60 s, lab_tracker_test
//   npm run test:load -- --agents 60 --seconds 120 --db lab_tracker_test --out ../docs/testing/load.json
//
// The production entry point (server.js) runs as a separate process (own event loop, default pg pool), with
// a random JWT secret that is never printed. Each simulated agent logs in through /api/agent/login, then
//   - posts a batch of 100 command events every 2 s       (NFR-PERF-03: p95 <= 500 ms)
//   - calls GET /api/agent/status every 10 s              (NFR-PERF-04: p95 <= 100 ms)
// Afterwards one incremental teacher poll per participation at the end cursor (no new events) is measured
// (NFR-PERF-05: <= 50 KB regardless of stored events). The schema of the test database is reset first.
const crypto = require('crypto');
const net = require('net');
const path = require('path');
const fs = require('fs');
const { spawn } = require('child_process');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { assertTestDatabaseName, ensureDatabase, poolFor, resetSchema, childEnv } = require('./test-database');
const { MigrationRunner } = require('../src/db/migration-runner');

const TARGETS = { eventsP95Ms: 500, statusP95Ms: 100, idlePollMaxBytes: 50 * 1024 };

function parseArgs(argv) {
  const o = { agents: 60, seconds: 60, db: 'lab_tracker_test', out: null, batch: 100, eventIntervalMs: 2000, statusIntervalMs: 10000 };
  for (let i = 0; i < argv.length; i += 1) {
    const k = argv[i].replace(/^--/, '');
    const v = argv[i + 1];
    if (!(k in o)) throw new Error(`Unknown option --${k}`);
    o[k] = ['db', 'out'].includes(k) ? v : Number(v);
    i += 1;
  }
  return o;
}

const percentile = (values, p) => {
  if (values.length === 0) return null;
  const s = [...values].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.ceil((p / 100) * s.length) - 1)];
};
const summary = (values) => ({
  samples: values.length, p50_ms: percentile(values, 50), p95_ms: percentile(values, 95), p99_ms: percentile(values, 99),
  max_ms: values.length ? Math.max(...values) : null,
});
const round = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, typeof v === 'number' ? Math.round(v * 10) / 10 : v]));

function freePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.once('error', reject);
    s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); });
  });
}

async function waitForServer(base, child) {
  for (let i = 0; i < 100; i += 1) {
    if (child.exitCode !== null) throw new Error(`server exited early (code ${child.exitCode})`);
    try { if ((await fetch(`${base}/api/current-lab`)).ok) return; } catch { /* not yet */ }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('server did not start');
}

async function timed(fn) {
  const t0 = process.hrtime.bigint();
  const res = await fn();
  return { res, ms: Number(process.hrtime.bigint() - t0) / 1e6 };
}

function commandBatch(n, agentNo, counter) {
  const now = new Date().toISOString();
  return Array.from({ length: n }, () => {
    counter.seq += 1;
    return { event_id: crypto.randomUUID(), type: 'command.executed', seq: counter.seq, occurred_at: now,
      data: { command: `gcc -o prog${agentNo} main.c && ./prog${agentNo} --run ${counter.seq}`, cwd: '/home/student/lab', exit_code: 0, shell: 'bash', history_id: counter.seq } };
  });
}

async function main() {
  const opt = parseArgs(process.argv.slice(2));
  const database = assertTestDatabaseName(opt.db);
  const secret = crypto.randomBytes(48).toString('base64url'); // never printed
  const password = crypto.randomBytes(12).toString('base64url');
  await ensureDatabase(database);
  const pool = poolFor(database);
  let child;
  try {
    // 1. Fresh schema + fictional data (one bcrypt hash shared by all fictional students).
    await resetSchema(pool, database);
    await new MigrationRunner({ pool }).up({ skipManual: true });
    const hash = await bcrypt.hash(password, 10);
    await pool.query("INSERT INTO teachers (teacher_id, teacher_code, login_id, name, password_hash) VALUES (1, 'T1', 'load.teacher', 'Load Teacher', $1)", [hash]);
    await pool.query("INSERT INTO lab_sessions (lab_id, lab_name) VALUES (1, 'Load Lab')");
    const students = Array.from({ length: opt.agents }, (_, i) => ({ usn: `1LT24CS${String(i + 1).padStart(3, '0')}`, login: `load.student${i + 1}` }));
    for (const s of students) {
      await pool.query('INSERT INTO students (usn, name, login_id, password_hash) VALUES ($1, $2, $3, $4)', [s.usn, `Load Student ${s.login.slice(12)}`, s.login, hash]);
    }

    // 2. Production entry point in its own process.
    const port = await freePort();
    const env = { ...childEnv(database), JWT_SECRET: secret, HOST: '127.0.0.1', PORT: String(port), ACCESS_LOG: 'false',
      LOGIN_RATE_LIMIT_PER_IP: '100000', NODE_ENV: 'production' };
    child = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], { env, stdio: ['ignore', 'ignore', 'pipe'] });
    let serverStderr = '';
    child.stderr.on('data', (d) => { serverStderr = (serverStderr + d).slice(-4000); });
    const base = `http://127.0.0.1:${port}`;
    await waitForServer(base, child);

    const teacher = jwt.sign({ teacher_id: 1, login_id: 'load.teacher', name: 'Load Teacher', role: 'teacher' }, secret,
      { algorithm: 'HS256', expiresIn: '2h', subject: '1', issuer: 'lab-tracker', audience: 'lab-tracker-api' });
    const call = (method, p, body, token) => fetch(base + p, {
      method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const startLab = await call('POST', '/api/start-lab', { duration: Math.max(10, Math.ceil(opt.seconds / 60) + 10) }, teacher);
    if (!startLab.ok) throw new Error(`start-lab failed: HTTP ${startLab.status}`);

    // 3. Agents log in (sequentially: bcrypt dominates and is not under test here).
    const agents = [];
    for (const [i, s] of students.entries()) {
      const r = await call('POST', '/api/agent/login', { login_id: s.login, password, client: { platform: 'linux', hostname: `lt-${i}`, shell: 'bash', agent_version: 'load' } });
      const body = await r.json();
      if (!r.ok) throw new Error(`agent login ${i + 1} failed: HTTP ${r.status} ${body && body.code}`);
      agents.push({ no: i + 1, token: body.token, participationId: body.participation_id, counter: { seq: 0 } });
    }

    // 4. Steady load for opt.seconds; timers are staggered so requests are spread over the interval.
    const eventsMs = [];
    const statusMs = [];
    const errors = { events: 0, status: 0, rejected_events: 0 };
    let accepted = 0;
    const timers = [];
    const pending = new Set();
    const track = (p) => { pending.add(p); p.finally(() => pending.delete(p)); };
    const deadline = Date.now() + opt.seconds * 1000;
    for (const a of agents) {
      const sendEvents = () => track((async () => {
        const { res, ms } = await timed(() => call('POST', '/api/agent/events', { events: commandBatch(opt.batch, a.no, a.counter) }, a.token));
        const body = await res.json().catch(() => null);
        eventsMs.push(ms);
        if (!res.ok) errors.events += 1;
        else { accepted += body.accepted.length; errors.rejected_events += body.rejected.length; }
      })().catch(() => { errors.events += 1; }));
      const sendStatus = () => track((async () => {
        const { res, ms } = await timed(() => call('GET', '/api/agent/status', undefined, a.token));
        await res.arrayBuffer();
        statusMs.push(ms);
        if (!res.ok) errors.status += 1;
      })().catch(() => { errors.status += 1; }));
      const offsetE = Math.floor(Math.random() * opt.eventIntervalMs);
      const offsetS = Math.floor(Math.random() * opt.statusIntervalMs);
      timers.push(setTimeout(() => { sendEvents(); timers.push(setInterval(() => { if (Date.now() < deadline) sendEvents(); }, opt.eventIntervalMs)); }, offsetE));
      timers.push(setTimeout(() => { sendStatus(); timers.push(setInterval(() => { if (Date.now() < deadline) sendStatus(); }, opt.statusIntervalMs)); }, offsetS));
    }
    await new Promise((r) => setTimeout(r, opt.seconds * 1000));
    timers.forEach((t) => clearInterval(t));
    await Promise.allSettled([...pending]);

    // 5. NFR-PERF-05: idle incremental poll (cursor at the end) for every participation.
    const stored = Number((await pool.query('SELECT count(*) AS n FROM activity_logs WHERE event_id IS NOT NULL')).rows[0].n);
    const idleBytes = [];
    const idleMs = [];
    for (const a of agents) {
      let cursor = null;
      for (;;) { // follow the cursor to the end
        const q = cursor ? `?after=${encodeURIComponent(cursor)}` : '';
        const r = await (await call('GET', `/api/participations/${a.participationId}/events${q}`, undefined, teacher)).json();
        if (r.events.length === 0) break;
        cursor = r.next_cursor;
      }
      const { res, ms } = await timed(() => call('GET', `/api/participations/${a.participationId}/events?after=${encodeURIComponent(cursor)}`, undefined, teacher));
      idleBytes.push((await res.arrayBuffer()).byteLength);
      idleMs.push(ms);
    }
    const dashboard = await timed(() => call('GET', '/api/active-sessions', undefined, teacher));
    const dashboardBytes = (await dashboard.res.arrayBuffer()).byteLength;

    const report = {
      run_at: new Date().toISOString(), node: process.version, platform: `${process.platform} ${process.arch}`, database,
      config: { agents: opt.agents, seconds: opt.seconds, batch: opt.batch, event_interval_ms: opt.eventIntervalMs, status_interval_ms: opt.statusIntervalMs },
      events_post: round(summary(eventsMs)), status_get: round(summary(statusMs)),
      accepted_events: accepted, stored_agent_command_events: stored, errors,
      idle_poll: { participations: idleBytes.length, max_bytes: Math.max(...idleBytes), p95_ms: round({ v: percentile(idleMs, 95) }).v },
      active_sessions: { rows: opt.agents, bytes: dashboardBytes, ms: Math.round(dashboard.ms) },
      targets: TARGETS,
    };
    report.verdict = {
      'NFR-PERF-03': report.events_post.p95_ms <= TARGETS.eventsP95Ms && errors.events === 0 ? 'PASS' : 'FAIL',
      'NFR-PERF-04': report.status_get.p95_ms <= TARGETS.statusP95Ms && errors.status === 0 ? 'PASS' : 'FAIL',
      'NFR-PERF-05': report.idle_poll.max_bytes <= TARGETS.idlePollMaxBytes ? 'PASS' : 'FAIL',
    };
    console.log(JSON.stringify(report, null, 2));
    if (opt.out) fs.writeFileSync(path.resolve(opt.out), `${JSON.stringify(report, null, 2)}\n`);
    if (Object.values(report.verdict).includes('FAIL')) {
      if (serverStderr) console.error(`server stderr (tail):\n${serverStderr}`);
      process.exitCode = 1;
    }
  } finally {
    if (child && child.exitCode === null) { child.kill('SIGTERM'); await new Promise((r) => setTimeout(r, 500)); if (child.exitCode === null) child.kill('SIGKILL'); }
    await resetSchema(pool, database).catch(() => {});
    await pool.end();
  }
}

main().catch((error) => { console.error(`Load test error: ${error.message}`); process.exit(1); });
