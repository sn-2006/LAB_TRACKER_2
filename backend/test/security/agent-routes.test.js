'use strict';
// HTTP tests for Agent API endpoints (POST /api/agent/login, GET /api/agent/status, POST /api/agent/logout).
// Tests FR-SA-03..05, FR-PC-01..13, SEC-03, SEC-04, SEC-08.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const bcrypt = require('bcryptjs');
const { startApp } = require('../../test-support/app-under-test');

const TEST_STUDENT_HASH = bcrypt.hashSync('student_pass123', 10);

let h;
before(async () => {
  h = await startApp();
});
after(async () => {
  await h.close();
});

test('POST /api/agent/login: rejects missing or invalid input with 400 VALIDATION', async () => {
  const cases = [
    {},
    { login_id: 'alice' },
    { password: 'student_pass123' },
    { login_id: 123, password: 'student_pass123' },
    { login_id: 'alice', password: 123 },
    { login_id: 'a'.repeat(129), password: 'pass' },
  ];

  for (const body of cases) {
    const res = await fetch(`${h.baseUrl}/api/agent/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    assert.equal(res.status, 400);
    const json = await res.json();
    assert.equal(json.code, 'VALIDATION');
  }
});

test('POST /api/agent/login: rejects unknown student or wrong password with 401 INVALID_CREDENTIALS', async () => {
  // Case A: unknown student (no rows)
  h.pool.reset([
    { rows: [], rowCount: 0 }, // findByLoginIdForAuth
  ]);

  const res1 = await fetch(`${h.baseUrl}/api/agent/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ login_id: 'unknown_student', password: 'some_password' }),
  });
  assert.equal(res1.status, 401);
  const json1 = await res1.json();
  assert.equal(json1.code, 'INVALID_CREDENTIALS');

  // Case B: wrong password
  h.pool.reset([
    {
      rows: [
        {
          usn: '1XX24CS001',
          name: 'Alice',
          login_id: 'alice',
          clg_email: 'alice@clg.edu',
          password_hash: TEST_STUDENT_HASH,
          is_active: true,
        },
      ],
      rowCount: 1,
    },
  ]);

  const res2 = await fetch(`${h.baseUrl}/api/agent/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ login_id: 'alice', password: 'wrong_password' }),
  });
  assert.equal(res2.status, 401);
  const json2 = await res2.json();
  assert.equal(json2.code, 'INVALID_CREDENTIALS');
});

test('POST /api/agent/login: returns 403 NO_ACTIVE_LAB when no lab is running', async () => {
  h.pool.reset([
    // 1. student auth
    {
      rows: [
        {
          usn: '1XX24CS001',
          name: 'Alice',
          login_id: 'alice',
          clg_email: 'alice@clg.edu',
          password_hash: TEST_STUDENT_HASH,
          is_active: true,
        },
      ],
      rowCount: 1,
    },
    // 2. findActiveAt -> null
    { rows: [], rowCount: 0 },
    // 3. findNextAfter -> upcoming scheduled lab
    {
      rows: [
        {
          lab_session_id: 42,
          start_time: '2026-11-22T14:00:00.000Z',
          end_time: '2026-11-22T16:00:00.000Z',
        },
      ],
      rowCount: 1,
    },
  ]);

  const res = await fetch(`${h.baseUrl}/api/agent/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ login_id: 'alice', password: 'student_pass123' }),
  });
  assert.equal(res.status, 403);
  const json = await res.json();
  assert.equal(json.code, 'NO_ACTIVE_LAB');
  assert.equal(json.next_lab.lab_session_id, 42);
});

test('POST /api/agent/login: successful join returns token, connection_id, participation_id, lab', async () => {
  const labStart = '2026-11-22T10:00:00.000Z';
  const labEnd = '2026-11-22T12:00:00.000Z';

  h.pool.reset([
    // 1. student auth
    {
      rows: [
        {
          usn: '1XX24CS001',
          name: 'Alice',
          login_id: 'alice',
          clg_email: 'alice@clg.edu',
          password_hash: TEST_STUDENT_HASH,
          is_active: true,
        },
      ],
      rowCount: 1,
    },
    // 2. findActiveAt
    {
      rows: [{ lab_session_id: 1, lab_id: 1, start_time: labStart, end_time: labEnd, is_active: true }],
      rowCount: 1,
    },
    // 2b. per-student join lock (Phase 8, NFR-REL-08)
    { rows: [{}], rowCount: 1 },
    // 3. closeOpenConnectionsOf (supersede)
    { rows: [], rowCount: 0 },
    // 4. findOrCreate (existing check) -> none
    { rows: [], rowCount: 0 },
    // 5. findOrCreate (insert)
    {
      rows: [
        {
          participation_id: 5,
          lab_session_id: 1,
          usn: '1XX24CS001',
          first_joined_at: new Date().toISOString(),
          last_seen_at: new Date().toISOString(),
          closed_at: null,
        },
      ],
      rowCount: 1,
    },
    // 6. insertConnection
    {
      rows: [
        {
          student_lab_id: 501,
          participation_id: 5,
          usn: '1XX24CS001',
          lab_id: 1,
          login_time: new Date().toISOString(),
          last_seen_at: new Date().toISOString(),
          logout_time: null,
          client_platform: 'win32',
          client_host: 'lab-pc-1',
          agent_version: '1.0.0',
        },
      ],
      rowCount: 1,
    },
  ]);

  const res = await fetch(`${h.baseUrl}/api/agent/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      login_id: 'alice',
      password: 'student_pass123',
      client: { platform: 'win32', hostname: 'lab-pc-1', shell: 'powershell', agent_version: '1.0.0' },
    }),
  });

  assert.equal(res.status, 200);
  const json = await res.json();
  assert.equal(json.participation_id, 5);
  assert.equal(json.connection_id, 501);
  assert.equal(json.resumed, false);
  assert.equal(json.lab.lab_session_id, 1);
  assert.ok(json.token);
  assert.ok(json.expires_at);
  assert.ok(json.server_time);
});

test('GET /api/agent/status: verifies connection and returns status active', async () => {
  const token = h.studentToken({ connection_id: 501, participation_id: 5, lab_session_id: 1 });

  h.pool.reset([
    // 1. requireStudentAuth findConnectionState
    {
      rows: [
        {
          student_lab_id: 501,
          participation_id: 5,
          usn: '1XX24CS001',
          login_time: '2026-11-22T10:00:00Z',
          logout_time: null,
          last_seen_at: '2026-11-22T10:00:00Z',
          close_reason: null,
        },
      ],
      rowCount: 1,
    },
    // 2. touchConnection: UPDATE student_lab_sessions
    {
      rows: [
        {
          student_lab_id: 501,
          participation_id: 5,
          usn: '1XX24CS001',
          last_seen_at: new Date().toISOString(),
          logout_time: null,
        },
      ],
      rowCount: 1,
    },
    // 3. touchConnection: UPDATE lab_participations
    { rows: [], rowCount: 1 },
    // 4. findActiveAt
    {
      rows: [
        {
          lab_session_id: 1,
          start_time: new Date(Date.now() - 3600000).toISOString(), // relative to now: the state depends on the real clock
          end_time: new Date(Date.now() + 3600000).toISOString(),
          is_active: true,
        },
      ],
      rowCount: 1,
    },
  ]);

  const res = await fetch(`${h.baseUrl}/api/agent/status`, {
    headers: { Authorization: `Bearer ${token}` },
  });

  assert.equal(res.status, 200);
  const json = await res.json();
  assert.equal(json.state, 'active');
  assert.ok(json.lab_end_time);
  assert.ok(json.server_time);
});

test('GET /api/agent/status: returns 401 REVOKED when connection was superseded or closed', async () => {
  const token = h.studentToken({ connection_id: 501, participation_id: 5, lab_session_id: 1 });

  h.pool.reset([
    // requireStudentAuth findConnectionState: connection has been closed!
    {
      rows: [
        {
          student_lab_id: 501,
          participation_id: 5,
          usn: '1XX24CS001',
          login_time: '2026-11-22T10:00:00Z',
          logout_time: '2026-11-22T10:05:00Z',
          last_seen_at: '2026-11-22T10:04:00Z',
          close_reason: 'SUPERSEDED',
        },
      ],
      rowCount: 1,
    },
  ]);

  const res = await fetch(`${h.baseUrl}/api/agent/status`, {
    headers: { Authorization: `Bearer ${token}` },
  });

  assert.equal(res.status, 401);
  const json = await res.json();
  assert.equal(json.code, 'REVOKED');
});

test('GET /api/agent/status: rejects teacher token with 403 FORBIDDEN_ROLE', async () => {
  const teacherToken = h.teacherToken();
  const res = await fetch(`${h.baseUrl}/api/agent/status`, {
    headers: { Authorization: `Bearer ${teacherToken}` },
  });
  assert.equal(res.status, 403);
  const json = await res.json();
  assert.equal(json.code, 'FORBIDDEN_ROLE');
});

test('POST /api/agent/logout: cleanly terminates connection with 204 No Content', async () => {
  const token = h.studentToken({ connection_id: 501, participation_id: 5, lab_session_id: 1 });

  h.pool.reset([
    // 1. requireStudentAuth findConnectionState: open
    {
      rows: [
        {
          student_lab_id: 501,
          participation_id: 5,
          usn: '1XX24CS001',
          login_time: '2026-11-22T10:00:00Z',
          logout_time: null,
          last_seen_at: '2026-11-22T10:00:00Z',
          close_reason: null,
        },
      ],
      rowCount: 1,
    },
    // 2. leave closeConnection: UPDATE student_lab_sessions
    {
      rows: [
        {
          student_lab_id: 501,
          logout_time: new Date().toISOString(),
          close_reason: 'STUDENT_EXIT',
        },
      ],
      rowCount: 1,
    },
  ]);

  const res = await fetch(`${h.baseUrl}/api/agent/logout`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ reason: 'student_exit' }),
  });

  assert.equal(res.status, 204);
});
