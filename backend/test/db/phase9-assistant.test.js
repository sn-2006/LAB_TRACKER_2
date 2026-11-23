'use strict';
// Phase 9C against real PostgreSQL (TEST database) through the real HTTP app:
//   Lab Assistant accounts (CLI create / set-password), login, laboratory isolation in the API and services,
//   role separation (teacher / student / assistant), reassignment and deactivation effective immediately,
//   one active assistant per laboratory, connectivity and health of the assistant's laboratory.
const { test, describe, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { once } = require('events');
const { spawnSync } = require('child_process');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { integrationDatabase, poolFor, resetSchema, childEnv, LATEST_MIGRATION } = require('../../test-support/test-database');
const { MigrationRunner } = require('../../src/db/migration-runner');
const { createApp } = require('../../src/app');
const { parseConfig } = require('../../src/config');

const DB = integrationDatabase();
const SECRET = 'phase9ctestsecretvalueabcdefghijklmnopqrstuvwxyz01';
const STUDENT_PW = 'fictional-agent-pw';
const ASSIST_PW = 'fictional-assistant-pw';
const SCRIPTS = path.join(__dirname, '..', '..', 'scripts');

describe('Phase 9C Lab Assistant role (PostgreSQL + HTTP)', { skip: !DB && 'set LAB_TRACKER_TEST_DATABASE (npm run test:db)' }, () => {
  let pool;
  let server;
  let base;
  let hash;
  const q = async (sql, p) => (await pool.query(sql, p)).rows;
  const cli = (script, args, input) => spawnSync(process.execPath, [path.join(SCRIPTS, script), ...args, '--database', DB],
    { env: childEnv(DB), encoding: 'utf8', input });
  const teacher = jwt.sign({ teacher_id: 1, login_id: 't1', name: 'Dr. One', role: 'teacher' }, SECRET,
    { algorithm: 'HS256', expiresIn: '1h', subject: '1', issuer: 'lab-tracker', audience: 'lab-tracker-api' });
  const call = async (method, p, body, token) => {
    const res = await fetch(base + p, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await res.text();
    return { status: res.status, json: text ? JSON.parse(text) : null };
  };
  const assistantLogin = async (login_id, password = ASSIST_PW) => call('POST', '/api/assistant/login', { login_id, password });

  before(async () => {
    pool = poolFor(DB);
    hash = await bcrypt.hash(STUDENT_PW, 10);
    const config = { ...parseConfig({ JWT_SECRET: SECRET, HOST: '127.0.0.1', ACCESS_LOG: 'false' }), sessionsDir: fs.mkdtempSync(path.join(os.tmpdir(), 'labtracker-p9c-')) };
    const app = createApp({ pool, config, logger: { info() {}, warn() {}, error() {} } });
    server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    base = `http://127.0.0.1:${server.address().port}`;
  });
  after(async () => {
    if (server) { server.closeAllConnections(); await new Promise((r) => server.close(r)); }
    await resetSchema(pool, DB);
    await pool.end();
  });

  beforeEach(async () => {
    await resetSchema(pool, DB);
    await new MigrationRunner({ pool }).up({ to: LATEST_MIGRATION });
    await pool.query("INSERT INTO teachers (teacher_id, teacher_code, login_id, name, password_hash) VALUES (1, 'T1', 't1', 'Dr. One', $1)", [hash]);
    await pool.query(`INSERT INTO lab_sessions (lab_id, lab_name, department, location) VALUES
      (1, 'CSE Lab 1', 'CSE', 'Block A'), (2, 'CSE Lab 2', 'CSE', 'Block B'), (3, 'CSE Lab 3', 'CSE', 'Block C')`);
    await pool.query("INSERT INTO subjects (subject_id, subject_code, subject_name) VALUES (1, 'OS', 'Operating Systems'), (2, 'DBMS', 'Database Systems')");
    await pool.query("INSERT INTO students (usn, name, login_id, password_hash) VALUES ('1XX24CS001', 'Alice', 'alice', $1)", [hash]);
    for (const [login, lab] of [['asst.one', '1'], ['asst.two', '2']]) {
      assert.equal(cli('manage-lab-assistant.js', ['create', '--login-id', login, '--name', `Assistant ${lab}`, '--lab-id', lab, '--yes']).status, 0);
      const pw = cli('set-password.js', ['--role', 'lab_assistant', '--login-id', login, '--yes', '--stdin'], `${ASSIST_PW}\n`);
      assert.equal(pw.status, 0, pw.stderr);
      assert.ok(!(pw.stdout + pw.stderr).includes(ASSIST_PW), 'password never printed');
    }
  });

  async function sessions() {
    const a = (await call('POST', '/api/start-lab', { duration: 60, lab_id: 1, subject_id: 1 }, teacher)).json.session;
    await pool.query(`INSERT INTO active_lab_sessions (lab_id, subject_id, start_time, end_time, is_active, created_by)
      VALUES (2, 2, NOW() - INTERVAL '3 hours', NOW() - INTERVAL '2 hours', TRUE, 1)`);
    const [b] = await q('SELECT lab_session_id FROM active_lab_sessions WHERE lab_id = 2');
    return { a, b };
  }

  test('CLI rules: one active assistant per laboratory, unique login ID, unknown laboratory; list shows no secrets', async () => {
    const dup = cli('manage-lab-assistant.js', ['create', '--login-id', 'asst.three', '--name', 'Three', '--lab-id', '1', '--yes']);
    assert.deepEqual([dup.status, /already has an active Lab Assistant/.test(dup.stderr)], [1, true]);
    const same = cli('manage-lab-assistant.js', ['create', '--login-id', 'ASST.ONE', '--name', 'X', '--lab-id', '3', '--yes']);
    assert.match(same.stderr, /already used/);
    assert.match(cli('manage-lab-assistant.js', ['create', '--login-id', 'x', '--name', 'X', '--lab-id', '99', '--yes']).stderr, /No laboratory/);
    assert.equal(cli('manage-lab-assistant.js', ['create', '--login-id', 'x', '--name', 'X', '--lab-id', '3']).status, 2, '--yes required');
    const list = cli('manage-lab-assistant.js', ['list']);
    assert.match(list.stdout, /asst\.one  Assistant 1  laboratory 1 \(CSE Lab 1\)  active  password set/);
    assert.ok(!/\$2[aby]\$/.test(list.stdout), 'no hashes printed');
    const pwRow = (await q("SELECT password_hash FROM lab_assistants WHERE login_id = 'asst.one'"))[0];
    assert.match(pwRow.password_hash, /^\$2[aby]\$10\$/);
  });

  test('login: correct password -> lab_assistant token; wrong password / unknown / inactive -> 401 generic', async () => {
    const ok = await assistantLogin('asst.one');
    assert.deepEqual([ok.status, ok.json.assistant.lab_id, ok.json.assistant.name], [200, 1, 'Assistant 1']);
    const claims = jwt.verify(ok.json.token, SECRET, { algorithms: ['HS256'] });
    assert.deepEqual([claims.role, claims.assistant_id > 0, 'lab_id' in claims], ['lab_assistant', true, false], 'laboratory not in the token');
    for (const [id, pw] of [['asst.one', 'wrong-password-x'], ['nobody', ASSIST_PW]]) {
      const r = await assistantLogin(id, pw);
      assert.deepEqual([r.status, r.json.code], [401, 'INVALID_CREDENTIALS']);
    }
    await pool.query("UPDATE lab_assistants SET is_active = FALSE WHERE login_id = 'asst.two'");
    assert.equal((await assistantLogin('asst.two')).status, 401);
    assert.equal((await call('POST', '/api/login', { login_id: 'asst.one', password: ASSIST_PW })).status, 401, 'teacher login does not accept assistants');
  });

  test('laboratory isolation: an assistant sees only its laboratory; other laboratories answer 404', async () => {
    const { a, b } = await sessions();
    const one = (await assistantLogin('asst.one')).json.token;
    const two = (await assistantLogin('asst.two')).json.token;
    const lab = (await call('GET', '/api/assistant/laboratory', undefined, one)).json;
    assert.deepEqual([lab.laboratory.lab_name, lab.laboratory.location, lab.current.lab_session_id], ['CSE Lab 1', 'Block A', a.lab_session_id]);
    assert.deepEqual((await call('GET', '/api/assistant/sessions', undefined, one)).json.map((s) => s.lab_session_id), [a.lab_session_id]);
    assert.deepEqual((await call('GET', '/api/assistant/sessions', undefined, two)).json.map((s) => s.lab_session_id), [b.lab_session_id]);
    const own = await call('GET', `/api/assistant/sessions/${a.lab_session_id}`, undefined, one);
    assert.deepEqual([own.status, own.json.session.lab_name, own.json.attendance.final], [200, 'CSE Lab 1', false]);
    const foreign = await call('GET', `/api/assistant/sessions/${b.lab_session_id}`, undefined, one);
    const missing = await call('GET', '/api/assistant/sessions/999999', undefined, one);
    assert.deepEqual([foreign.status, foreign.json.code, foreign.json.error], [missing.status, missing.json.code, missing.json.error], 'indistinguishable from a missing session');
    assert.deepEqual((await call('GET', '/api/assistant/subjects', undefined, one)).json.map((s) => [s.subject_code, s.sessions]), [['OS', 1]]);
    assert.deepEqual((await call('GET', '/api/assistant/subjects', undefined, two)).json.map((s) => s.subject_code), ['DBMS']);
  });

  test('role separation: assistant tokens are refused on teacher and agent routes; teacher/student tokens on assistant routes', async () => {
    const { a } = await sessions();
    const asst = (await assistantLogin('asst.one')).json.token;
    for (const [m, p, body] of [['GET', '/api/labs'], ['GET', '/api/active-sessions'], ['GET', `/api/labs/${a.lab_session_id}/attendance`],
      ['POST', '/api/start-lab', { duration: 30, lab_id: 1, subject_id: 1 }], ['POST', '/api/end-lab', {}], ['GET', '/api/laboratories'],
      ['POST', '/api/laboratories', { lab_name: 'X' }], ['PUT', '/api/subjects/1/students', { usns: [] }], ['GET', `/api/participations/1/events`],
      ['GET', '/api/students?q=a'], ['GET', '/api/lab-assistants']]) {
      assert.equal((await call(m, p, body, asst)).status, 403, `${m} ${p}`);
    }
    assert.equal((await call('GET', '/api/agent/status', undefined, asst)).status, 403);
    const student = (await call('POST', '/api/agent/login', { login_id: 'alice', password: STUDENT_PW })).json.token;
    for (const p of ['/api/assistant/laboratory', '/api/assistant/sessions', '/api/assistant/health']) {
      assert.equal((await call('GET', p, undefined, teacher)).status, 403, `teacher ${p}`);
      assert.equal((await call('GET', p, undefined, student)).status, 403, `student ${p}`);
      assert.equal((await call('GET', p)).status, 401, `anonymous ${p}`);
    }
    assert.equal((await call('GET', '/api/assistant/sessions?size=0', undefined, asst)).json.code, 'VALIDATION');
  });

  test('teachers reassign and deactivate assistants; the change applies to existing tokens at once', async () => {
    const { a } = await sessions();
    const token = (await assistantLogin('asst.one')).json.token;
    const list = (await call('GET', '/api/lab-assistants', undefined, teacher)).json;
    const one = list.find((x) => x.login_id === 'asst.one');
    assert.deepEqual([one.lab_name, one.has_password], ['CSE Lab 1', true]);
    assert.equal((await call('GET', '/api/laboratories', undefined, teacher)).json.find((l) => l.lab_id === 1).assistant_name, 'Assistant 1');
    const busy = await call('PUT', `/api/lab-assistants/${one.assistant_id}/laboratory`, { lab_id: 2 }, teacher);
    assert.deepEqual([busy.status, busy.json.code], [409, 'LAB_HAS_ASSISTANT']);
    assert.equal((await call('PUT', `/api/lab-assistants/${one.assistant_id}/laboratory`, { lab_id: 3 }, teacher)).status, 200);
    assert.equal((await call('GET', `/api/assistant/sessions/${a.lab_session_id}`, undefined, token)).status, 404, 'old laboratory no longer visible');
    assert.equal((await call('GET', '/api/assistant/laboratory', undefined, token)).json.laboratory.lab_name, 'CSE Lab 3');
    assert.equal((await call('PATCH', `/api/lab-assistants/${one.assistant_id}`, { is_active: false }, teacher)).json.is_active, false);
    const disabled = await call('GET', '/api/assistant/laboratory', undefined, token);
    assert.deepEqual([disabled.status, disabled.json.code], [401, 'ACCOUNT_DISABLED']);
    // Laboratory 1 is free now: a replacement can be created; reactivating the old one where lab 3 is free works.
    assert.equal(cli('manage-lab-assistant.js', ['create', '--login-id', 'asst.new', '--name', 'New', '--lab-id', '1', '--yes']).status, 0);
    assert.equal((await call('PATCH', `/api/lab-assistants/${one.assistant_id}`, { is_active: true }, teacher)).status, 200);
  });

  test('connectivity and health of the assistant laboratory: workstation, agent version, active/stale/disconnected', async () => {
    const { a } = await sessions();
    const asst = (await assistantLogin('asst.one')).json.token;
    const join = await call('POST', '/api/agent/login', { login_id: 'alice', password: STUDENT_PW, client: { platform: 'linux', hostname: 'ws-07', shell: 'bash', agent_version: '1.0.0' } });
    assert.equal(join.json.lab.lab_session_id, a.lab_session_id);
    let c = (await call('GET', '/api/assistant/connectivity', undefined, asst)).json;
    assert.deepEqual(c.workstations.map((w) => [w.usn, w.workstation, w.platform, w.agent_version, w.state]), [['1XX24CS001', 'ws-07', 'linux', '1.0.0', 'active']]);
    assert.deepEqual(c.counts, { active: 1, stale: 0, disconnected: 0 });
    await pool.query("UPDATE student_lab_sessions SET last_seen_at = NOW() - INTERVAL '2 minutes'");
    c = (await call('GET', '/api/assistant/connectivity', undefined, asst)).json;
    assert.equal(c.workstations[0].state, 'stale');
    await call('POST', '/api/agent/logout', { reason: 'student_exit' }, join.json.token);
    c = (await call('GET', '/api/assistant/connectivity', undefined, asst)).json;
    assert.deepEqual([c.workstations[0].state, c.workstations[0].close_reason], ['disconnected', 'student_exit']);
    const h = (await call('GET', '/api/assistant/health', undefined, asst)).json;
    assert.deepEqual([h.server.status, h.database.status, h.session_running, h.agent_versions, h.workstations.disconnected], ['ok', 'ok', true, ['1.0.0'], 1]);
    assert.equal(typeof h.database.latency_ms, 'number');
    // The other assistant's laboratory has no running session and no workstations.
    const two = (await assistantLogin('asst.two')).json.token;
    const h2 = (await call('GET', '/api/assistant/health', undefined, two)).json;
    assert.deepEqual([h2.session_running, h2.workstations], [false, { active: 0, stale: 0, disconnected: 0 }]);
  });
});
