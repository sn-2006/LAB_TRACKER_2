'use strict';
const { LATEST_MIGRATION } = require('../../test-support/test-database');
// Phase 8 against real PostgreSQL (TEST database) through the real HTTP app on 127.0.0.1:
//   8.2 lab lifecycle (FR-LM-01..03/06..08), 8.4 attendance (FR-AT-01..06), 8.3 teacher timeline and
//   active sessions (FR-TM-01..06), 8.8 history/search (FR-HI-01..04), NFR-REL-04/08.
// Skipped unless LAB_TRACKER_TEST_DATABASE is set (npm run test:db).
const { test, describe, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { once } = require('events');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { integrationDatabase, poolFor, resetSchema } = require('../../test-support/test-database');
const { MigrationRunner } = require('../../src/db/migration-runner');
const { createApp } = require('../../src/app');
const { parseConfig } = require('../../src/config');

const DB = integrationDatabase();
const SECRET = 'phase8testsecretvalueabcdefghijklmnopqrstuvwxyz012';
const PASSWORD = 'fictional-agent-pw';
const MIN = 60_000;

describe('Phase 8 lifecycle, attendance, timeline, history (PostgreSQL + HTTP)', { skip: !DB && 'set LAB_TRACKER_TEST_DATABASE (npm run test:db)' }, () => {
  let pool;
  let server;
  let base;
  let app;
  let hash;
  const serverErrors = []; // server-side http.error log entries (shown when an assertion fails)
  let offsetMs = 0; // app clock = real time + offset (lets a lab 'run' for minutes in a test)
  const q = async (sql, p) => (await pool.query(sql, p)).rows;
  const teacher = jwt.sign({ teacher_id: 1, login_id: 'teacher.demo', name: 'T', role: 'teacher' }, SECRET,
    { algorithm: 'HS256', expiresIn: '1h', subject: '1', issuer: 'lab-tracker', audience: 'lab-tracker-api' });
  const call = async (method, path, body, token = teacher) => {
    // Phase 9A: start-lab needs a laboratory and a subject (seeded below as 1 / 1).
    const payload = path === '/api/start-lab' && body ? { lab_id: 1, subject_id: 1, ...body } : body;
    const res = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: payload === undefined ? undefined : JSON.stringify(payload) });
    const text = await res.text();
    return { status: res.status, json: text ? JSON.parse(text) : null };
  };
  const login = (login_id) => call('POST', '/api/agent/login', { login_id, password: PASSWORD }, null);
  const cmd = (command) => ({ event_id: crypto.randomUUID(), type: 'command.executed', seq: 1, occurred_at: new Date().toISOString(),
    data: { command, cwd: '.', exit_code: 0, shell: 'bash', history_id: 1 } });

  before(async () => {
    pool = poolFor(DB);
    hash = await bcrypt.hash(PASSWORD, 10);
    // Own empty legacy sessions dir: %TEMP% may contain unrelated files like 1.log.
    const config = { ...parseConfig({ JWT_SECRET: SECRET, HOST: '127.0.0.1', ACCESS_LOG: 'false' }), sessionsDir: fs.mkdtempSync(path.join(os.tmpdir(), 'labtracker-p8-')) };
    app = createApp({ pool, config, logger: { info() {}, warn() {}, error: (event, f) => serverErrors.push(`${f.error_code || ''} ${f.error_message}`) }, now: () => Date.now() + offsetMs });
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
    offsetMs = 0;
    await resetSchema(pool, DB);
    await new MigrationRunner({ pool }).up({ to: LATEST_MIGRATION });
    await pool.query("INSERT INTO teachers (teacher_id, teacher_code, login_id, name, password_hash) VALUES (1, 'T1', 'teacher.demo', 'Demo Teacher', $1)", [hash]);
    await pool.query("INSERT INTO lab_sessions (lab_id, lab_name) VALUES (1, 'OS Lab')");
    await pool.query("INSERT INTO subjects (subject_id, subject_code, subject_name) VALUES (1, 'OS', 'Operating Systems')");
    await pool.query(`INSERT INTO students (usn, name, login_id, password_hash) VALUES
      ('1XX24CS001', 'Alice', 'alice', $1), ('1XX24CS002', 'Bob', 'bob', $1), ('1XX24CS003', 'Carol', 'carol', $1)`, [hash]);
  });

  test('start now records the teacher; overlap -> 409; too long -> 400; start in the past -> 400', async () => {
    const s = await call('POST', '/api/start-lab', { duration: 60 });
    assert.equal(s.status, 200);
    assert.equal(s.json.status, 'active');
    assert.equal(s.json.session.created_by, 1);
    const overlap = await call('POST', '/api/start-lab', { duration: 30, scheduled_start: new Date(Date.now() + 10 * MIN).toISOString() });
    assert.deepEqual([overlap.status, overlap.json.code], [409, 'OVERLAP']);
    assert.equal((await call('POST', '/api/start-lab', { duration: 481 })).json.code, 'INVALID_DURATION');
    assert.equal((await call('POST', '/api/start-lab', { duration: 30, scheduled_start: new Date(Date.now() - 5 * MIN).toISOString() })).json.code, 'START_IN_PAST');
    const later = await call('POST', '/api/start-lab', { duration: 30, scheduled_start: new Date(Date.now() + 2 * 60 * MIN).toISOString() });
    assert.equal(later.json.status, 'scheduled', 'non-overlapping schedule accepted');
    assert.equal((await q('SELECT count(*)::int AS n FROM active_lab_sessions'))[0].n, 2);
  });

  test('concurrent starts: exactly one occurrence is created (advisory lock)', async () => {
    const results = await Promise.all([1, 2, 3, 4].map(() => call('POST', '/api/start-lab', { duration: 60 })));
    assert.equal(results.filter((r) => r.status === 200).length, 1);
    assert.equal(results.filter((r) => r.status === 409).length, 3);
  });

  test('cancel a scheduled lab: cancelled_at set, times unchanged (FR-LM-07, B5)', async () => {
    const start = new Date(Date.now() + 60 * MIN);
    const s = await call('POST', '/api/start-lab', { duration: 30, scheduled_start: start.toISOString() });
    const before = (await q('SELECT start_time, end_time FROM active_lab_sessions'))[0];
    const c = await call('POST', '/api/end-lab', {});
    assert.deepEqual([c.status, c.json.message], [200, 'Lab session cancelled']);
    const after = (await q('SELECT start_time, end_time, cancelled_at, is_active FROM active_lab_sessions'))[0];
    assert.deepEqual([after.start_time.getTime(), after.end_time.getTime()], [before.start_time.getTime(), before.end_time.getTime()]);
    assert.ok(after.cancelled_at && after.is_active === false);
    assert.equal((await call('POST', '/api/end-lab', { lab_session_id: s.json.session.lab_session_id })).json.code, 'INVALID_STATE');
    assert.equal((await call('POST', '/api/end-lab', { lab_session_id: 9999 })).json.code, 'NO_SESSION');
  });

  test('end a running lab: only its connections close (TEACHER_ENDED), participations closed, attendance frozen', async () => {
    const lab = (await call('POST', '/api/start-lab', { duration: 60 })).json.session;
    const alice = (await login('alice')).json;
    await pool.query("INSERT INTO student_lab_sessions (usn, lab_id, login_time) VALUES ('1XX24CS003', 1, NOW())"); // legacy session
    const prov = await call('GET', `/api/labs/${lab.lab_session_id}/attendance`);
    assert.equal(prov.json.final, false);
    assert.deepEqual(prov.json.records.map((r) => [r.usn, r.status]).find((x) => x[0] === '1XX24CS002'), ['1XX24CS002', 'absent']);

    offsetMs = 10 * MIN; // the teacher ends the lab 10 minutes later
    const e = await call('POST', '/api/end-lab', {});
    assert.deepEqual([e.status, e.json.message], [200, 'Lab session ended']);
    const occ = (await q('SELECT ended_at, attendance_finalized_at, is_active FROM active_lab_sessions'))[0];
    assert.ok(occ.ended_at && occ.attendance_finalized_at && occ.is_active === false);
    const conns = await q('SELECT usn, close_reason FROM student_lab_sessions ORDER BY usn');
    assert.deepEqual(conns.map((c) => c.close_reason), ['TEACHER_ENDED', 'TEACHER_ENDED']);
    assert.ok((await q('SELECT closed_at FROM lab_participations'))[0].closed_at);
    const final = await call('GET', `/api/labs/${lab.lab_session_id}/attendance`);
    assert.equal(final.json.final, true);
    const byUsn = Object.fromEntries(final.json.records.map((r) => [r.usn, r]));
    assert.equal(byUsn['1XX24CS001'].status, 'present');
    assert.equal(byUsn['1XX24CS001'].connection_count, 1);
    assert.equal(byUsn['1XX24CS002'].status, 'absent');
    assert.equal((await q('SELECT count(*)::int AS n FROM attendance_records'))[0].n, 3);
    const latest = await call('GET', '/api/attendance');
    assert.ok(latest.json.every((r) => r.usn && r.name && r.status && r.final === true), 'dashboard contract: usn, name (+ status)');
    assert.equal((await call('GET', '/api/agent/status', undefined, alice.token)).json.close_reason, 'teacher_ended');
  });

  test('policy: late, partial and present from crafted intervals; reconnect within grace keeps the status (NFR-REL-04)', async () => {
    const start = new Date(Date.now() - 100 * MIN);
    const end = new Date(Date.now() - 40 * MIN);           // a 60-minute lab that has ended
    const [{ lab_session_id: id }] = await q(`INSERT INTO active_lab_sessions (lab_id, start_time, end_time, created_by)
      VALUES (1, $1::timestamptz, $2::timestamptz, 1) RETURNING lab_session_id`, [start, end]);
    const join = async (usn, intervals) => {
      const [{ participation_id: p }] = await q(`INSERT INTO lab_participations (lab_session_id, usn, first_joined_at, last_seen_at, closed_at)
        VALUES ($1, $2, $3, $4, $5) RETURNING participation_id`, [id, usn, intervals[0][0], intervals.at(-1)[1], end]);
      for (const [a, b] of intervals) {
        await q(`INSERT INTO student_lab_sessions (usn, lab_id, participation_id, login_time, logout_time, last_seen_at, close_reason)
          VALUES ($1, 1, $2, $3::timestamptz, $4::timestamptz, $4, 'STUDENT_EXIT')`, [usn, p, a, b]);
      }
    };
    const t = (m) => new Date(start.getTime() + m * MIN);
    await join('1XX24CS001', [[t(0), t(30)], [t(32), t(60)]]);   // 58 of 60 min, 2-min gap reconnect -> present
    await join('1XX24CS002', [[t(15), t(60)]]);                  // 45 min = 75 %, joined 15 min late -> present + late flag (Phase 9B)
    await join('1XX24CS003', [[t(0), t(20)]]);                   // 20 of 60 -> partial
    const report = await app.locals.expiryService.runOnce(new Date());
    assert.equal(report.finalized, 1);
    const recs = Object.fromEntries((await call('GET', `/api/labs/${id}/attendance`)).json.records.map((r) => [r.usn, r]));
    assert.deepEqual([recs['1XX24CS001'].status, recs['1XX24CS002'].status, recs['1XX24CS003'].status], ['present', 'present', 'partial']);
    assert.deepEqual([recs['1XX24CS001'].late, recs['1XX24CS002'].late, recs['1XX24CS003'].late], [false, true, false], 'late is a separate indicator');
    assert.deepEqual([recs['1XX24CS002'].attendance_percent, recs['1XX24CS003'].attendance_percent], [75, 33.33]);
    assert.deepEqual([recs['1XX24CS001'].connected_seconds, recs['1XX24CS001'].connection_count], [58 * 60, 2]);
    assert.equal((await app.locals.expiryService.runOnce(new Date())).finalized, 0, 'idempotent');
    // An occurrence created before Phase 8 (created_by NULL) is never finalised automatically.
    await q("INSERT INTO active_lab_sessions (lab_id, start_time, end_time) VALUES (1, NOW() - interval '3 hours', NOW() - interval '2 hours')");
    assert.equal((await app.locals.expiryService.runOnce(new Date())).finalized, 0);
  });

  test('20 concurrent logins of one student: 1 participation, at most 1 open connection (NFR-REL-08)', async () => {
    await call('POST', '/api/start-lab', { duration: 60 });
    const results = await Promise.all(Array.from({ length: 20 }, () => login('alice')));
    assert.ok(results.every((r) => r.status === 200), JSON.stringify({ statuses: results.map((r) => r.status), serverErrors }));
    assert.equal((await q('SELECT count(*)::int AS n FROM lab_participations'))[0].n, 1);
    assert.equal((await q('SELECT count(*)::int AS n FROM student_lab_sessions WHERE logout_time IS NULL'))[0].n, 1);
  });

  test('teacher timeline: cursor-based, incremental, 404/400 on bad input; active sessions carry connection state', async () => {
    await call('POST', '/api/start-lab', { duration: 60 });
    const a = (await login('alice')).json;
    const batch = [cmd('ls'), cmd('gcc main.c'), { event_id: crypto.randomUUID(), type: 'file.created', seq: 3, occurred_at: new Date().toISOString(),
      data: { path: 'src/main.c', size: 12, sha256: 'b'.repeat(64), binary: false } }];
    assert.equal((await call('POST', '/api/agent/events', { events: batch }, a.token)).json.accepted.length, 3);
    const p1 = await call('GET', `/api/participations/${a.participation_id}/events?limit=2`);
    assert.equal(p1.json.events.length, 2);
    const p2 = await call('GET', `/api/participations/${a.participation_id}/events?after=${p1.json.next_cursor}`);
    assert.equal(p2.json.events.length, 1, 'the third event on the second page');
    const all = [...p1.json.events, ...p2.json.events];
    assert.equal(new Set(all.map((e) => e.event_id)).size, 3, 'pages cover every event once');
    assert.ok(all.find((e) => e.type === 'file.created').data.path === 'src/main.c');
    const idle = await call('GET', `/api/participations/${a.participation_id}/events?after=${p2.json.next_cursor}`);
    assert.deepEqual([idle.json.events.length, idle.json.next_cursor], [0, p2.json.next_cursor], 'nothing new -> empty, same cursor');
    await call('POST', '/api/agent/events', { events: [cmd('make')] }, a.token);
    const fresh = await call('GET', `/api/participations/${a.participation_id}/events?after=${p2.json.next_cursor}`);
    assert.deepEqual(fresh.json.events.map((e) => e.data.command), ['make']);
    assert.equal((await call('GET', '/api/participations/99999/events')).status, 404);
    assert.equal((await call('GET', `/api/participations/${a.participation_id}/events?after=garbage`)).status, 400);
    const sessions = (await call('GET', '/api/active-sessions')).json;
    const row = sessions.find((s) => s.usn === '1XX24CS001');
    assert.deepEqual([row.participation_id, row.connection_state, row.terminal, row.files], [a.participation_id, 'ACTIVE', '', '']);
  });

  test('GET /api/attendance: the legacy fallback uses the SAME selected lab_session_id (regression)', async () => {
    // Pre-Phase 8 occurrence (created_by NULL), ended 10 min ago; Carol's legacy session spans its end and was
    // closed 5 min ago, so she is "present at the end" of THIS lab but not of any later one.
    const [legacy] = await q(`INSERT INTO active_lab_sessions (lab_id, start_time, end_time, is_active)
      VALUES (1, NOW() - INTERVAL '60 minutes', NOW() - INTERVAL '10 minutes', TRUE) RETURNING lab_session_id`);
    await pool.query(`INSERT INTO student_lab_sessions (usn, lab_id, login_time, logout_time)
      VALUES ('1XX24CS003', 1, NOW() - INTERVAL '50 minutes', NOW() - INTERVAL '5 minutes')`);
    // Newer occurrences with HIGHER ids that must not be chosen: a cancelled one in the past and a future scheduled one.
    await pool.query(`INSERT INTO active_lab_sessions (lab_id, start_time, end_time, is_active, cancelled_at)
      VALUES (1, NOW() - INTERVAL '8 minutes', NOW() + INTERVAL '5 minutes', FALSE, NOW())`);
    const sched = await call('POST', '/api/start-lab', { duration: 30, scheduled_start: new Date(Date.now() + 120 * MIN).toISOString() });
    assert.equal(sched.json.status, 'scheduled');
    assert.ok(sched.json.session.lab_session_id > legacy.lab_session_id);
    // Old behaviour: the fallback re-selected "the highest lab_session_id" (the scheduled lab) and returned [].
    const att = await call('GET', '/api/attendance');
    assert.equal(att.status, 200);
    assert.deepEqual(att.json, [{ usn: '1XX24CS003', name: 'Carol' }]);
    // No started occurrence at all -> empty list without the legacy query.
    await pool.query('DELETE FROM student_lab_sessions');
    await pool.query('DELETE FROM active_lab_sessions WHERE lab_session_id = $1', [legacy.lab_session_id]);
    await pool.query('DELETE FROM active_lab_sessions WHERE cancelled_at IS NOT NULL');
    assert.deepEqual((await call('GET', '/api/attendance')).json, []);
  });

  test('history and search (FR-HI-01..04)', async () => {
    const lab = (await call('POST', '/api/start-lab', { duration: 60 })).json.session;
    await login('alice');
    offsetMs = 10 * MIN;
    await call('POST', '/api/end-lab', {});
    await call('POST', '/api/start-lab', { duration: 30, scheduled_start: new Date(Date.now() + 120 * MIN).toISOString() });
    const labs = (await call('GET', '/api/labs')).json;
    assert.deepEqual(labs.map((l) => l.state), ['scheduled', 'ended']);
    assert.deepEqual([labs[1].participants, labs[1].created_by_name], [1, 'Demo Teacher']);
    const counts = (l) => [l.present_count, l.late_count, l.partial_count, l.absent_count];
    assert.deepEqual(counts(labs[1]), [1, 0, 0, 2], 'FR-HI-01: frozen attendance counts');
    assert.deepEqual(counts(labs[0]), [0, 0, 0, 0], 'scheduled lab: nothing frozen yet');
    const detail = (await call('GET', `/api/labs/${lab.lab_session_id}`)).json;
    assert.equal(detail.attendance.final, true);
    assert.equal(detail.participants.length, 1);
    assert.deepEqual((await call('GET', '/api/students?q=ali')).json.map((s) => s.usn), ['1XX24CS001']);
    assert.equal((await call('GET', '/api/students?q=1XX24CS')).json.length, 3);
    const hist = (await call('GET', '/api/students/1XX24CS001/history')).json;
    assert.deepEqual([hist.length, hist[0].lab_session_id, hist[0].status], [1, lab.lab_session_id, 'present']);
    assert.equal((await call('GET', '/api/students/NOPE/history')).status, 404);
    assert.equal((await call('GET', '/api/labs/abc')).status, 400);
    assert.equal((await call('GET', '/api/labs', undefined, null)).status, 401);
  });
});
