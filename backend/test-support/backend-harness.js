'use strict';
// Golden-master harness: runs a COPY of the backend in a temporary directory against a fake `pg`.
// Safety guarantees (Phase 3, approval D-T1):
//   - never reads backend/.env (the process changes into the temp copy, which has no .env)
//   - never connects to PostgreSQL (`pg` is replaced by ./fake-pg.js)
//   - file reads/writes of the backend (../sessions) land in <tmp>/sessions, never in the real
//     sessions/ or lab_users/ directories
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const net = require('net');
const { once } = require('events');
const fakePg = require('./fake-pg');

const REAL_BACKEND = path.resolve(__dirname, '..');
const REAL_REPO = path.resolve(REAL_BACKEND, '..');
const EXCLUDED = new Set(['node_modules', 'test', 'test-support', 'package-lock.json']);

// HARNESS_SOURCE_DIR (optional) lets a reviewer prove the harness detects changes by pointing it at a
// deliberately modified copy of the backend sources (mutation check). Default: the real backend.
function copyBackendSources(destDir) {
  const sourceDir = process.env.HARNESS_SOURCE_DIR ? path.resolve(process.env.HARNESS_SOURCE_DIR) : REAL_BACKEND;
  for (const name of fs.readdirSync(sourceDir)) {
    if (EXCLUDED.has(name) || name.startsWith('.env')) continue;
    fs.cpSync(path.join(sourceDir, name), path.join(destDir, name), { recursive: true });
  }
}

async function findFreePort() {
  const srv = net.createServer();
  srv.listen(0, '127.0.0.1');
  await once(srv, 'listening');
  const { port } = srv.address();
  srv.close();
  await once(srv, 'close');
  return port;
}

function listFiles(dir, base = dir, skip = new Set()) {
  const out = {};
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (skip.has(full)) continue;
    if (entry.isDirectory()) Object.assign(out, listFiles(full, base, skip));
    else out[path.relative(base, full).split(path.sep).join('/')] = fs.readFileSync(full, 'utf8');
  }
  return out;
}

// `env` (optional) adds or overrides backend settings for this copy, e.g. { LEGACY_STUDENT_API: 'true' }.
async function startBackendCopy({ jwtSecret, env = {} }) {
  const tmpRoot = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'labtracker-golden-')));
  if (tmpRoot.startsWith(REAL_REPO)) throw new Error('Refusing to run: temp dir is inside the repository');
  const backendDir = path.join(tmpRoot, 'backend');
  const sessionsDir = path.join(tmpRoot, 'sessions');
  fs.mkdirSync(backendDir);
  fs.mkdirSync(sessionsDir);
  copyBackendSources(backendDir);
  fs.symlinkSync(path.join(REAL_BACKEND, 'node_modules'), path.join(backendDir, 'node_modules'), 'junction');

  // Replace `pg` (resolved to the same real path the copied server.js will resolve to).
  const pgPath = require.resolve('pg', { paths: [REAL_BACKEND] });
  require.cache[pgPath] = { id: pgPath, filename: pgPath, loaded: true, exports: fakePg };

  // Deterministic, isolated environment. Real PG* settings and every backend setting from the
  // developer's shell are removed; the copy listens on loopback only (never reachable from the LAN).
  // The access log (one line per request) is switched off here so the golden master stays focused on
  // behaviour; it is covered by its own tests (test/http/access-log.test.js).
  // The expiry timer (Phase 6) is switched off: it would send queries to the fake pool at unpredictable
  // moments and consume the scripted results of the recorded cases.
  const BACKEND_SETTINGS = ['HOST', 'CORS_ORIGINS', 'LEGACY_STUDENT_API', 'ACCESS_LOG', 'TEACHER_TOKEN_TTL', 'BCRYPT_COST',
    'LOGIN_RATE_LIMIT_PER_ID', 'LOGIN_RATE_LIMIT_PER_IP', 'LOGIN_RATE_LIMIT_WINDOW_SECONDS',
    'RECONNECT_GRACE_SECONDS', 'HEARTBEAT_STALE_SECONDS', 'LAB_ENDING_WARNING_SECONDS', 'EXPIRY_INTERVAL_SECONDS',
    'EVENT_BATCH_MAX_COUNT', 'EVENT_BATCH_MAX_BYTES', 'EVENT_WINDOW_TOLERANCE_SECONDS',
    'MAX_LAB_MINUTES', 'SCHEDULE_PAST_TOLERANCE_SECONDS', 'ATTENDANCE_PRESENT_PERCENT', 'ATTENDANCE_PARTIAL_PERCENT', 'ATTENDANCE_LATE_MINUTES', 'ATTENDANCE_COUNT_STALE'];
  for (const key of Object.keys(process.env)) {
    if (key.startsWith('PG') || BACKEND_SETTINGS.includes(key)) delete process.env[key];
  }
  const port = await findFreePort();
  Object.assign(process.env, { PORT: String(port), HOST: '127.0.0.1', ACCESS_LOG: 'false', EXPIRY_INTERVAL_SECONDS: '0', JWT_SECRET: jwtSecret, TZ: 'UTC' }, env);

  // Capture the HTTP server the app creates so it can be closed after the tests.
  const servers = [];
  const originalListen = http.Server.prototype.listen;
  http.Server.prototype.listen = function patchedListen(...args) {
    servers.push(this);
    return originalListen.apply(this, args);
  };
  const originalCwd = process.cwd();
  const originalLog = console.log;
  try {
    process.chdir(backendDir); // dotenv reads <cwd>/.env -> none exists in the copy
    console.log = () => {};    // silence startup banners
    require(path.join(backendDir, 'server.js'));
  } finally {
    http.Server.prototype.listen = originalListen;
    process.chdir(originalCwd);
  }
  if (!servers[0].listening) await once(servers[0], 'listening');
  console.log = originalLog;

  const skip = new Set([backendDir]);
  return {
    baseUrl: `http://127.0.0.1:${port}`,
    tmpRoot,
    sessionsDir,
    fakePool: fakePg.FakePool,
    snapshotFiles: () => listFiles(tmpRoot, tmpRoot, skip),
    async close() {
      for (const s of servers) {
        s.closeAllConnections();
        await new Promise((resolve) => s.close(resolve));
      }
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    },
  };
}

module.exports = { startBackendCopy };
