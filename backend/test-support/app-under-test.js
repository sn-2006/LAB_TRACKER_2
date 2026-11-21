'use strict';
// In-process test server for focused HTTP tests (Phase 4).
//   - real createApp() with a scripted fake pool: no PostgreSQL, no network beyond loopback
//   - listens on 127.0.0.1 with an ephemeral port (never reachable from the LAN)
//   - sessionsDir is a fresh temporary directory (never the real sessions/ or lab_users/)
//   - logger entries are captured in memory
const fs = require('fs');
const os = require('os');
const path = require('path');
const { once } = require('events');
const jwt = require('jsonwebtoken');
const { createApp } = require('../src/app');
const { parseConfig } = require('../src/config');

// Dummy value for tests only (letters, never a real secret).
const TEST_SECRET = 'apptestsecretvalueabcdefghijklmnopqrstuvwxyz';

class ScriptedPool {
  constructor() { this.script = []; this.log = []; }
  reset(script = []) { this.script = script.slice(); this.log = []; }
  on() { return this; }
  // Transactions (Phase 7 event ingestion): the "client" shares the script and the log of the pool.
  // BEGIN/COMMIT/ROLLBACK are answered directly: they neither consume scripted results nor appear in the log.
  async connect() {
    return {
      query: (text, params) => (/^\s*(BEGIN|COMMIT|ROLLBACK)\s*;?\s*$/i.test(String(text))
        ? Promise.resolve({ rows: [], rowCount: 0 })
        : this.query(text, params)),
      release() {},
    };
  }
  async query(text, params) {
    this.log.push({ text: String(text).replace(/\s+/g, ' ').trim(), params: params === undefined ? null : params });
    const next = this.script.shift();
    if (!next) throw new Error('ScriptedPool: no scripted result for this query');
    if (next.error) throw Object.assign(new Error(next.error), next.code ? { code: next.code } : {});
    const rows = next.rows || [];
    return { rows, rowCount: next.rowCount === undefined ? rows.length : next.rowCount };
  }
}

function captureLogger() {
  const entries = [];
  const make = (level) => (event, fields = {}) => entries.push({ level, event, ...fields });
  return { entries, logger: { info: make('info'), warn: make('warn'), error: make('error') } };
}

// `options.now` (optional): fake clock for the rate limiter.
async function startApp(env = {}, options = {}) {
  // Exclusive temp root per app: <root>/sessions is the log directory, so tests can assert that
  // nothing was created anywhere else under <root>.
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'labtracker-app-'));
  const sessionsDir = path.join(root, 'sessions');
  fs.mkdirSync(sessionsDir);
  const config = { ...parseConfig({ JWT_SECRET: TEST_SECRET, HOST: '127.0.0.1', ...env }), sessionsDir };
  const pool = new ScriptedPool();
  const { entries, logger } = captureLogger();
  const app = createApp({ pool, config, logger, ...(options.now ? { now: options.now } : {}) });
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  return {
    baseUrl,
    pool,
    logs: entries,
    root,
    sessionsDir,
    config,
    // A token as issued by TokenService since P4-7 (role, sub, iss, aud, HS256). Override claims or
    // options to build invalid variants.
    teacherToken: (claims = {}, options = {}) =>
      jwt.sign({ teacher_id: 1, login_id: 'teacher.demo', name: 'Demo Teacher', role: 'teacher', ...claims }, TEST_SECRET,
        { algorithm: 'HS256', expiresIn: '1h', subject: '1', issuer: 'lab-tracker', audience: 'lab-tracker-api', ...options }),
    studentToken: (claims = {}, options = {}) =>
      jwt.sign({ sub: '1XX24CS001', usn: '1XX24CS001', login_id: 'alice', name: 'Alice Smith', role: 'student', connection_id: 101, participation_id: 1, lab_session_id: 1, ...claims }, TEST_SECRET,
        { algorithm: 'HS256', expiresIn: '1h', issuer: 'lab-tracker', audience: 'lab-tracker-api', ...options }),
    async close() {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
      fs.rmSync(root, { recursive: true, force: true });
    },
  };
}

module.exports = { startApp, ScriptedPool, TEST_SECRET };
