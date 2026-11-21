'use strict';
// Teacher APIs to view connected students and their connection history (FR-TM-01, FR-HI-04).
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startApp } = require('../../test-support/app-under-test');

let h;
before(async () => {
  h = await startApp();
});
after(async () => {
  await h.close();
});

test('GET /api/students/:usn/connections: returns student connection history', async () => {
  const teacherToken = h.teacherToken();

  h.pool.reset([
    {
      rows: [
        {
          connection_id: 102,
          participation_id: 10,
          lab_id: 1,
          lab_session_id: 2,
          usn: '1XX24CS001',
          login_time: '2026-11-22T10:10:00Z',
          logout_time: null,
          last_seen_at: '2026-11-22T10:15:00Z',
          close_reason: null,
          client_platform: 'win32',
          client_host: 'lab-pc-1',
          agent_version: '1.0.0',
        },
        {
          connection_id: 101,
          participation_id: 10,
          lab_id: 1,
          lab_session_id: 2,
          usn: '1XX24CS001',
          login_time: '2026-11-22T10:00:00Z',
          logout_time: '2026-11-22T10:08:00Z',
          last_seen_at: '2026-11-22T10:07:00Z',
          close_reason: 'SUPERSEDED',
          client_platform: 'win32',
          client_host: 'lab-pc-1',
          agent_version: '1.0.0',
        },
      ],
      rowCount: 2,
    },
  ]);

  const res = await fetch(`${h.baseUrl}/api/students/1XX24CS001/connections`, {
    headers: { Authorization: `Bearer ${teacherToken}` },
  });

  assert.equal(res.status, 200);
  const rows = await res.json();
  assert.equal(rows.length, 2);
  assert.equal(rows[0].connection_id, 102);
  assert.equal(rows[1].close_reason, 'SUPERSEDED');
});

test('GET /api/participations/:id/connections: returns connections of a participation', async () => {
  const teacherToken = h.teacherToken();

  h.pool.reset([
    {
      rows: [
        {
          connection_id: 101,
          participation_id: 10,
          usn: '1XX24CS001',
          login_time: '2026-11-22T10:00:00Z',
          logout_time: '2026-11-22T10:08:00Z',
          last_seen_at: '2026-11-22T10:07:00Z',
          close_reason: 'SUPERSEDED',
        },
      ],
      rowCount: 1,
    },
  ]);

  const res = await fetch(`${h.baseUrl}/api/participations/10/connections`, {
    headers: { Authorization: `Bearer ${teacherToken}` },
  });

  assert.equal(res.status, 200);
  const rows = await res.json();
  assert.equal(rows.length, 1);
  assert.equal(rows[0].participation_id, 10);
});

test('Connection history routes reject unauthenticated requests with 401', async () => {
  const res1 = await fetch(`${h.baseUrl}/api/students/1XX24CS001/connections`);
  assert.equal(res1.status, 401);

  const res2 = await fetch(`${h.baseUrl}/api/participations/10/connections`);
  assert.equal(res2.status, 401);
});
