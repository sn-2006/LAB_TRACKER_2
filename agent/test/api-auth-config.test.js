'use strict';
// ApiClient error classification against a stub HTTP server, Authenticator, AgentConfig.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const os = require('os');
const path = require('path');
const { once } = require('events');
const { ApiClient, ApiError } = require('../src/api-client');
const { Authenticator, NoActiveLabError, LoginFailedError } = require('../src/auth');
const { ScriptedIO } = require('../src/terminal-io');
const { AgentConfig, ConfigError, assertWorkspaceAllowed } = require('../src/config');

let server;
let base;
let handler = () => {};
before(async () => {
  server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => handler(req, res, body ? JSON.parse(body) : null));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => new Promise((r) => { server.closeAllConnections(); server.close(r); }));

const reply = (res, status, json, headers = {}) => { res.writeHead(status, { 'Content-Type': 'application/json', ...headers }); res.end(json === undefined ? '' : JSON.stringify(json)); };
const tokenFor = (claims) => `h.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.s`;
const loginBody = (extra = {}) => ({ token: tokenFor({ usn: '1XX24CS001', role: 'student' }), expires_at: '2026-11-22T12:05:00Z', participation_id: 5, connection_id: 9, resumed: false,
  lab: { lab_session_id: 3, start_time: '2026-11-22T10:00:00Z', end_time: '2026-11-22T12:00:00Z' }, server_time: new Date(Date.now() + 2000).toISOString(), ...extra });

test('ApiClient classifies responses and sends the bearer token', async () => {
  const api = new ApiClient({ baseUrl: base, timeoutMs: 200 });
  api.setToken('tok-123');
  const cases = [
    [503, { error: 'x' }, 'retryable'], [500, undefined, 'retryable'], [429, { code: 'RATE_LIMITED' }, 'retryable'],
    [401, { code: 'REVOKED', close_reason: 'superseded' }, 'auth'], [403, { code: 'NO_ACTIVE_LAB', next_lab: null }, 'no_active_lab'],
    [403, { code: 'FORBIDDEN_ROLE' }, 'fatal'], [400, { code: 'VALIDATION' }, 'fatal'], [413, { code: 'BATCH_TOO_LARGE' }, 'fatal'],
  ];
  for (const [status, json, kind] of cases) {
    let seenAuth;
    handler = (req, res) => { seenAuth = req.headers.authorization; reply(res, status, json, status === 429 ? { 'Retry-After': '7' } : {}); };
    const err = await api.getStatus().catch((e) => e);
    assert.ok(err instanceof ApiError, String(status));
    assert.equal(err.kind, kind, String(status));
    assert.equal(seenAuth, 'Bearer tok-123');
    if (status === 429) assert.equal(err.retryAfterMs, 7000);
    if (status === 401) assert.equal(err.body.close_reason, 'superseded');
  }
  handler = () => {}; // never answers
  assert.equal((await api.getStatus().catch((e) => e)).kind, 'retryable', 'timeout');
  const offline = new ApiClient({ baseUrl: 'http://127.0.0.1:9', timeoutMs: 500 });
  assert.equal((await offline.health().catch((e) => e)).kind, 'retryable', 'connection refused');
  assert.ok(!JSON.stringify(api).includes('tok-123'), 'token not serialised');
});

test('Authenticator: default login ID, hidden password, session fields and clock offset', async () => {
  let received;
  handler = (req, res, body) => { received = body; reply(res, 200, loginBody()); };
  const io = new ScriptedIO(['', 'fictional-pass']);
  const api = new ApiClient({ baseUrl: base });
  const s = await new Authenticator({ apiClient: api, io }).authenticate({ defaultLoginId: 'alice', client: { platform: 'linux' } });
  assert.deepEqual([received.login_id, received.password, received.client.platform], ['alice', 'fictional-pass', 'linux']);
  assert.equal(io.hiddenPrompts, 1);
  assert.deepEqual([s.usn, s.connectionId, s.participationId, s.labSessionId], ['1XX24CS001', 9, 5, 3]);
  assert.equal(s.labEnd.toISOString(), '2026-11-22T12:00:00.000Z');
  assert.ok(s.clockOffsetMs > 1000 && s.clockOffsetMs < 3000, `offset ${s.clockOffsetMs}`);
  assert.ok(api.hasToken);
  assert.ok(!io.text.includes('fictional-pass'), 'password never printed');
});

test('Authenticator: three wrong passwords -> LoginFailedError; no active lab -> NoActiveLabError with next lab', async () => {
  handler = (req, res) => reply(res, 401, { code: 'INVALID_CREDENTIALS' });
  const io = new ScriptedIO(['alice', 'a', 'alice', 'b', 'alice', 'c']);
  await assert.rejects(new Authenticator({ apiClient: new ApiClient({ baseUrl: base }), io }).authenticate({ defaultLoginId: 'alice' }), LoginFailedError);
  assert.equal((io.text.match(/Login failed/g) || []).length, 3);
  handler = (req, res) => reply(res, 403, { code: 'NO_ACTIVE_LAB', next_lab: { lab_session_id: 4, start_time: '2026-11-23T09:00:00Z' } });
  const err = await new Authenticator({ apiClient: new ApiClient({ baseUrl: base }), io: new ScriptedIO(['bob', 'pw']) }).authenticate({}).catch((e) => e);
  assert.ok(err instanceof NoActiveLabError);
  assert.equal(err.nextLab.lab_session_id, 4);
});

test('AgentConfig: sources, validation and workspace guard', () => {
  const home = os.homedir();
  const c = AgentConfig.fromEnvAndArgs({ argv: ['--backend', 'http://192.168.1.20:3001/', '--shell', 'bash'], env: {}, cwd: '/tmp/x', platform: 'linux', homedir: '/home/s', username: 'alice' });
  assert.deepEqual([c.backendUrl, c.shellPreference, c.defaultLoginId, c.dataDir], ['http://192.168.1.20:3001', 'bash', 'alice', path.resolve('/home/s/.lab-agent')]);
  assert.equal(c.resolveWorkspace('alice'), path.resolve('/tmp/x/lab_users/alice'));
  assert.equal(AgentConfig.fromEnvAndArgs({ env: { LAB_BACKEND_URL: 'http://h:1' }, username: 'a' }).backendUrl, 'http://h:1');
  const win = AgentConfig.fromEnvAndArgs({ env: { LOCALAPPDATA: 'C:\\Users\\a\\AppData\\Local' }, platform: 'win32', homedir: 'C:\\Users\\a', username: 'a' });
  assert.ok(win.dataDir.endsWith(path.join('Local', 'LabAgent')));
  for (const argv of [['--backend', 'ftp://x'], ['--backend', 'http://u:p@h'], ['--shell', 'zsh'], ['--bogus', 'x'], ['stray'], ['--backend']]) {
    assert.throws(() => AgentConfig.fromEnvAndArgs({ argv, env: {}, username: 'a' }), ConfigError, argv.join(' '));
  }
  assert.throws(() => c.resolveWorkspace('../etc'), ConfigError);
  assert.throws(() => assertWorkspaceAllowed(path.parse(process.cwd()).root, { homedir: home, dataDir: '/nowhere' }), /root/);
  assert.throws(() => assertWorkspaceAllowed(home, { homedir: home, dataDir: '/nowhere' }), /home directory/);
  assert.throws(() => assertWorkspaceAllowed(path.join(home, '.lab-agent', 'x'), { homedir: home, dataDir: path.join(home, '.lab-agent') }), /data directory/);
});
