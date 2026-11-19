'use strict';
// Golden cases for the legacy student endpoints with LEGACY_STUDENT_API=true on a loopback-only
// server (P4-4, FR-LG-02, SEC-06). Fictional data only. `recordHeaders` records the deprecation headers.
// Session-scoped endpoints first look the session up (SELECT ... WHERE student_lab_id = $1).
const H = ['deprecation', 'sunset'];
const studentFound = { rows: [{ usn: '1XX24CS901' }], rowCount: 1 };
const open = { rows: [{ student_lab_id: 8, logout_time: null }], rowCount: 1 };
const closed = { rows: [{ student_lab_id: 8, logout_time: new Date('2026-01-05T10:00:00.000Z') }], rowCount: 1 };
const none = { rows: [], rowCount: 0 };

// Values that must never reach a file path: traversal, separators, signs, fractions, injection.
const BAD_SESSION_IDS = ['../probe', '..\\probe', '1/..', '-1', '0', '1;rm -rf x', '%2e%2e%2fprobe', '01', 1.5, '1e3', ['8'], { id: 8 }, '2147483648'];

const c = (name, path, body, script, extra = {}) =>
  ({ name, method: 'POST', path, body, script, recordHeaders: H, ...extra });

module.exports = [
  // --- start-session ---
  c('start-session missing login_id', '/api/start-session', {}),
  c('start-session non-string login_id', '/api/start-session', { login_id: { $ne: null } }),
  c('start-session unknown student', '/api/start-session', { login_id: 'ghost' }, [none]),
  c('start-session no active lab', '/api/start-session', { login_id: 'demo_student1' }, [studentFound, { rows: [{ count: '0' }] }]),
  c('start-session duplicate', '/api/start-session', { login_id: 'demo_student1' }, [studentFound, { rows: [{ count: '1' }] }, { rows: [{ student_lab_id: 7 }], rowCount: 1 }]),
  c('start-session success', '/api/start-session', { login_id: 'demo_student1' }, [studentFound, { rows: [{ count: '1' }] }, none, { rows: [{ student_lab_id: 8 }] }, { rows: [], rowCount: 1 }]),
  c('start-session db error', '/api/start-session', { login_id: 'demo_student1' }, [{ error: 'db down' }]),

  // --- end-session ---
  c('end-session missing id', '/api/end-session', {}),
  c('end-session ok', '/api/end-session', { session_id: 8 }, [open, { rows: [], rowCount: 1 }]),
  c('end-session unknown session', '/api/end-session', { session_id: 99 }, [none]),
  c('end-session already closed', '/api/end-session', { session_id: 8 }, [closed]),
  c('end-session db error', '/api/end-session', { session_id: 8 }, [{ error: 'db down' }]),
  ...BAD_SESSION_IDS.map((id) => c(`end-session rejects session_id ${JSON.stringify(id)}`, '/api/end-session', { session_id: id })),

  // --- log-command ---
  c('log-command missing fields', '/api/log-command', { session_id: 8 }),
  c('log-command ok', '/api/log-command', { session_id: 8, command: 'gcc main.c -o main' }, [open]),
  c('log-command ok (digit-string id)', '/api/log-command', { session_id: '8', command: 'ls -la' }, [open]),
  c('log-command non-string command', '/api/log-command', { session_id: 8, command: ['rm', '-rf'] }),
  c('log-command unknown session', '/api/log-command', { session_id: 99, command: 'ls' }, [none]),
  c('log-command closed session', '/api/log-command', { session_id: 8, command: 'ls' }, [closed]),
  ...BAD_SESSION_IDS.map((id) => c(`log-command rejects session_id ${JSON.stringify(id)}`, '/api/log-command', { session_id: id, command: 'x' })),

  // --- log-file ---
  c('log-file missing fields', '/api/log-file', { content: 'x' }),
  c('log-file ok', '/api/log-file', { session_id: 8, content: 'MODIFIED: /w/main.c' }, [open]),
  c('log-file unknown session', '/api/log-file', { session_id: 99, content: 'x' }, [none]),
  c('log-file closed session', '/api/log-file', { session_id: 8, content: 'x' }, [closed]),
  ...BAD_SESSION_IDS.map((id) => c(`log-file rejects session_id ${JSON.stringify(id)}`, '/api/log-file', { session_id: id, content: 'x' })),

  // --- the flag does not affect other routes ---
  { name: 'unknown route (flag on)', method: 'GET', path: '/api/does-not-exist' },
  { name: 'current-lab has no deprecation headers', method: 'GET', path: '/api/current-lab', script: [none], recordHeaders: H },
];
